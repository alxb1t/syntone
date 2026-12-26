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
