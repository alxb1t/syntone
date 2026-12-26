import AppKit
import Testing

@testable import SyntoneKit

/// What macOS tells before the Mac sleeps, told by a test: no Mac is put to sleep.
@MainActor @Suite final class SleepTests: PlayerSuite {
    let center = NotificationCenter()

    @Test(arguments: [
        NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification,
    ])
    func itPausesBeforeTheMacSleepsAndStaysPaused(reason: Notification.Name) async throws {
        let player = try await open([left, right])
        let sleep = Sleep(pausing: player, center: center)
        player.play()
        try await ready(player)
        _ = try record(second)

        center.post(name: reason, object: nil)

        // The Mac may sleep as soon as that has returned.
        #expect(!player.isPlaying)
        #expect(!recorder.isRunning)

        time.pass(.seconds(600))
        for name in [
            NSWorkspace.didWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification,
        ] {
            center.post(name: name, object: nil)
        }
        recorder.loudspeakers.choose(TestLoudspeakers.others)
        recorder.loudspeakers.changeRate(to: 44_100)
        await settle()
        #expect(!player.isPlaying)
        #expect(!recorder.isRunning)

        player.play()
        #expect(recorder.isRunning)
        withExtendedLifetime(sleep) {}
    }

    /// The first track is not open yet when the Mac sleeps.
    @Test func whatWasStillOnItsWayDoesNotBeginAfterwards() async throws {
        files.held = ["left"]
        let player = try await open([left, right])
        let sleep = Sleep(pausing: player, center: center)
        player.play()
        center.post(name: NSWorkspace.willSleepNotification, object: nil)
        #expect(!player.isPlaying)

        files.held = []
        try await until { files.isOpen }
        await settle()

        #expect(!recorder.isRunning)
        withExtendedLifetime(sleep) {}
    }

    /// Headphones, whose loss the output tells: the button has to show it too.
    @Test func thePlayerIsPausedWhenTheHeadphonesAreUnplugged() async throws {
        recorder.loudspeakers.chosen = TestLoudspeakers.headphones
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)

        recorder.loudspeakers.unplug(TestLoudspeakers.headphones)

        #expect(!player.isPlaying)
        try await until { !recorder.isRunning }
        #expect(player.track?.name == "left")
        #expect(player.place == 1)
        player.play()
        #expect(isLevel(try record(second), 0.5, 0))
    }

    // MARK: Whatever was under way when the headphones went

    /// It was to sound as soon as it is open.
    @Test(arguments: [false, true])
    func aTrackThatIsStillOnItsWayIsNotHeardWithoutThem(afterNext: Bool) async throws {
        recorder.loudspeakers.chosen = TestLoudspeakers.headphones
        files.held = [afterNext ? "both" : "left"]
        let player = try await open([left, right, both])
        if afterNext {
            player.play()
            try await until { recorder.isRunning }
            player.pause()
            try await rested()
            player.next()
            player.next()
        }
        player.play()
        await settle()

        recorder.loudspeakers.unplug(TestLoudspeakers.headphones)
        #expect(!player.isPlaying)
        files.held = []
        try await until { files.isOpen }
        await settle()

        #expect(!recorder.isRunning)
        #expect(!recorder.loudspeakers.connected.contains(TestLoudspeakers.ofTheMac))
        player.play()
        try await ready(player)
        #expect(player.isPlaying)
        #expect(recorder.loudspeakers.connected.last == TestLoudspeakers.ofTheMac)
        #expect(try record(second).levels[0] > 0.2)
    }

    /// The Mac has told, on a thread of its own, and the press has its turn before what was told.
    @Test(arguments: [false, true])
    func aPressAtThatVeryMomentIsNotHeardWithoutThem(isKnown: Bool) async throws {
        recorder.loudspeakers.chosen = TestLoudspeakers.headphones
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)

        if isKnown {
            recorder.loudspeakers.beginToUnplug(TestLoudspeakers.headphones)
        } else {
            recorder.loudspeakers.chosen = TestLoudspeakers.ofTheMac  // and tells the rest later
        }
        player.next()
        let after = try record(soft)
        if !isKnown { recorder.loudspeakers.unplug(TestLoudspeakers.headphones) }
        try await until {
            time.pass(Output.doubt)
            return !player.isPlaying && !recorder.isRunning
        }

        if isKnown { #expect(after.left.allSatisfy { $0 == 0 }) }
        #expect(recorder.loudspeakers.connected == [TestLoudspeakers.headphones])
        #expect(player.track?.name == "right")
        player.play()
        #expect(isLevel(try record(second), 0, 0.5))
    }

    /// What can happen, in orders that chance gives: from the loss on, only a press of Play sounds.
    @Test(arguments: 1...20)
    func inWhateverOrderItAllHappensNothingIsHeardOfOtherLoudspeakers(seed: UInt64) async throws {
        var chance = Chance(seed: seed)
        let loudspeakers = recorder.loudspeakers
        loudspeakers.chosen = TestLoudspeakers.headphones
        files.held = Set(["left", "right", "both"].filter { _ in Bool.random(using: &chance) })
        let tracks = [
            Self.tone("left", 0.5, 0, seconds: 8), Self.tone("right", 0, 0.5, seconds: 8),
            Self.tone("both", 0.3, 0.3, seconds: 8),
        ]
        let player = try await open(tracks)
        player.play()
        if Bool.random(using: &chance) {
            await settle()
            _ = try record(second)
        }

        // The Mac tells of the loss in either order.
        var losses: [() -> Void] = [{ loudspeakers.unplug(TestLoudspeakers.headphones) }]
        if Bool.random(using: &chance) {
            losses.insert({ loudspeakers.choose(TestLoudspeakers.ofTheMac) }, at: 0)
        } else if Bool.random(using: &chance) {
            losses = [
                { loudspeakers.beginToUnplug(TestLoudspeakers.headphones) },
                { loudspeakers.onChange() },
            ]
        }
        var isLost = false
        for _ in 0..<12 {
            switch Int.random(in: 0..<9, using: &chance) {
            case 0: player.next()
            case 1: player.previous()
            case 2: player.notForMe(tracks[0].id)
            case 3: player.choose(player.selection == .everything ? .favourites : .everything)
            case 4: files.held = []
            case 5: _ = try record(soft)
            case 6: loudspeakers.changeRate(to: 44_100)
            case 7: await settle()
            default:
                if losses.isEmpty { continue }
                losses.removeFirst()()
                isLost = true
            }
        }
        while !losses.isEmpty {
            losses.removeFirst()()
            isLost = true
        }
        #expect(isLost)
        files.held = []
        try await until {
            time.pass(Output.doubt)
            return files.isOpen && !player.isSaving && !player.isPlaying && !recorder.isRunning
        }
        await settle()

        #expect(!player.isPlaying)
        #expect(!recorder.isRunning)
        #expect(!loudspeakers.connected.contains(TestLoudspeakers.ofTheMac))
    }

    private struct Chance: RandomNumberGenerator {
        var seed: UInt64

        /// SplitMix64: the same for the same seed.
        mutating func next() -> UInt64 {
            seed &+= 0x9E37_79B9_7F4A_7C15
            var value = seed
            value = (value ^ (value >> 30)) &* 0xBF58_476D_1CE4_E5B9
            value = (value ^ (value >> 27)) &* 0x94D0_49BB_1331_11EB
            return value ^ (value >> 31)
        }
    }

    // MARK: Other loudspeakers

    /// Next is pressed, or the track ends, while the sound is on its way to other loudspeakers.
    @Test func whatIsPressedOnTheWayToOtherLoudspeakersIsHeardThere() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        var heard = try record(second)

        recorder.loudspeakers.choose(TestLoudspeakers.headphones)
        player.next()
        heard = heard + (try record(soft))
        try await until {
            recorder.loudspeakers.connected.last == TestLoudspeakers.headphones
        }
        try await ready(player)
        heard = heard + (try record(2 * second))

        #expect(player.isPlaying)
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
    }
}
