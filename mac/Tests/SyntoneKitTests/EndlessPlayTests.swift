import Foundation
import Testing

@testable import SyntoneKit

/// How the player goes from track to track, with the cases of the web app: `web/browser/player.spec.ts`,
/// `picker.spec.ts`, `states.spec.ts` and `sitting.spec.ts`.
///
/// Nothing sounds but what a test records, so between two recordings a track has all the time to come.
@MainActor @Suite struct EndlessPlayTests {
    let soft = Stage.soft
    let second = 48_000
    let folder: MusicFolder
    let recorder: Recorder
    let time = TestTime()
    let files = Files()

    /// The tracks stand still, each at a level of its own: a step from one sample to the next is made by
    /// the player.
    let left = tone("left", 0.5, 0)
    let right = tone("right", 0, 0.5)
    let both = tone("both", 0.3, 0.3)

    init() throws {
        folder = try MusicFolder()
        recorder = try Recorder()
    }

    private static func tone(
        _ name: String, _ left: Float, _ right: Float, seconds: Double = 60,
        category: String = "Electronic", mood: String = "Calm"
    ) -> TestTrack {
        TestTrack(
            name: name, category: category, mood: mood,
            sound: Noise(frames: Int(seconds * 48_000), level: left, right: right))
    }

    /// Reads the tracks, and those that a test holds back only once it lets them go.
    @MainActor final class Files {
        var held: Set<String> = []
        private(set) var asked: [String] = []

        func open(_ track: Track, in folder: URL) async throws -> Voice {
            asked.append(track.name)
            while held.contains(track.name) { try await Task.sleep(for: .milliseconds(2)) }
            return try await Voice.open(LibraryFile(in: folder).audio(of: track))
        }
    }

    /// The tracks have their turns in this order, round after round. Another selection can be saved, as
    /// SQL.
    private func open(_ tracks: [TestTrack], selection: String? = nil) async throws -> Player {
        try folder.addLibrary(of: tracks)
        if let selection { try folder.run("UPDATE player SET \(selection)") }
        return await start()
    }

    private func start() async -> Player {
        let player = Player(
            library: LibraryFile(in: folder.url), output: recorder.output,
            defaults: folder.defaults,
            time: time.time, choose: \.lowerBound,
            open: { [files, folder] in try await files.open($0, in: folder.url) })
        await player.load()
        return player
    }

    /// The current track sounds with the next sample, and the next one waits for its end.
    private func ready(_ player: Player) async throws { try await until { player.isReady } }

    /// All that was recorded, left and right.
    struct Heard {
        var left: [Float] = []
        var right: [Float] = []

        /// The levels at the end.
        var levels: [Float] { [left.last ?? 0, right.last ?? 0] }

        var largestStep: Float {
            [left, right].map { samples in
                zip(samples, samples.dropFirst()).map { abs($1 - $0) }.max() ?? 0
            }.max() ?? 0
        }

        var quietest: Float { zip(left, right).map(max).min() ?? 0 }

        static func + (one: Heard, next: Heard) -> Heard {
            Heard(left: one.left + next.left, right: one.right + next.right)
        }
    }

    private func record(_ frames: Int) throws -> Heard {
        let (left, right) = try recorder.record(frames)
        return Heard(left: left, right: right)
    }

    /// The largest step that is no click: the way from silence to a level of 0.5 in 20 ms makes one of
    /// 0.0008.
    let click: Float = 0.001

    private func isLevel(_ heard: Heard, _ left: Float, _ right: Float) -> Bool {
        abs(heard.levels[0] - left) < 1e-4 && abs(heard.levels[1] - right) < 1e-4
    }

    // MARK: One track after another

    @Test func aTrackEndsWithAFadeOf4SecondsIntoTheNextWhichIsShownThen() async throws {
        let player = try await open([
            Self.tone("left", 0.5, 0, seconds: 10), Self.tone("right", 0, 0.5, seconds: 10),
        ])
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        player.play()
        try await ready(player)

        let before = try record(6 * second)
        #expect(player.track?.name == "left")
        #expect(before.right.allSatisfy { $0 == 0 })
        let fade = try record(4 * second)
        try await until { player.track?.name == "right" }
        #expect(player.fade == 4)
        #expect(player.hasPrevious)
        #expect(player.isPlaying)

        let angles = (0..<4 * second).map { .pi / 2 * Double($0) / Double(4 * second) }
        #expect(zip(fade.left, angles).allSatisfy { abs(Double($0) - 0.5 * cos($1)) < 1e-6 })
        #expect(zip(fade.right, angles).allSatisfy { abs(Double($0) - 0.5 * sin($1)) < 1e-6 })
    }

    /// Also a very short one.
    @Test func itGoesOnAndOnWithoutAGapOrAClick() async throws {
        let player = try await open([
            Self.tone("left", 0.5, 0, seconds: 1.2), Self.tone("right", 0, 0.5, seconds: 1),
            Self.tone("both", 0.3, 0.3, seconds: 0.1),
        ])
        player.play()
        var heard = Heard()
        while heard.left.count < 5 * second {
            try await ready(player)
            heard = heard + (try record(512))
        }

        #expect(heard.largestStep < click)
        let sound = Heard(
            left: Array(heard.left.dropFirst(soft)), right: Array(heard.right.dropFirst(soft)))
        #expect(sound.quietest > 0.05)
        // The order in which they were the loud one. The very short one never is.
        let loud = zip(heard.left, heard.right).compactMap { left, right in
            left > 0.45 && right < 0.2 ? "left" : right > 0.45 && left < 0.2 ? "right" : nil
        }
        let turns = zip([""] + loud, loud).filter { $0 != $1 }.map(\.1)
        #expect(turns.prefix(4) == ["left", "right", "left", "right"])
    }

    @Test func aTrackAloneRepeatsItselfOneOverTheOther() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 2)])
        player.play()
        var heard = Heard()
        for _ in 0..<3 {
            try await ready(player)
            heard = heard + (try record(second))  // each is one long before the next is over it
        }

        #expect(player.track?.name == "left")
        #expect(player.hasPrevious)
        #expect(heard.largestStep < click)
        #expect(heard.left.dropFirst(soft).allSatisfy { $0 > 0.499 })
        // Two of equal power together are louder than one: 0.5 × √2.
        let loudest = heard.left.max() ?? 0
        #expect(abs(loudest - 0.5 * Float(2).squareRoot()) < 1e-4)
    }

    @Test func aNextTrackThatComesOnlyAfterTheEndStartsThen() async throws {
        files.held = ["right"]
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 1), right])
        player.play()
        try await until { files.asked == ["left", "right"] }
        var heard = try record(second + 5_000)
        try await until { player.track?.name == "right" }
        #expect(player.isPlaying)
        heard = heard + (try record(5_000))
        #expect(isLevel(heard, 0, 0))

        files.held = []
        try await ready(player)
        heard = heard + (try record(5_000))
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
    }

    // MARK: Next and Previous

    @Test func nextAndPreviousFadeToTheOtherTrackInASecond() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        var heard = try record(second)

        player.next()
        #expect(player.track?.name == "right")
        #expect(player.hasPrevious)
        #expect(player.fade == 1)
        let fade = try record(second)
        #expect(fade.left.first == 0.5 && fade.right.first == 0)
        #expect(zip(fade.left, fade.right).allSatisfy { abs($0 * $0 + $1 * $1 - 0.25) < 1e-4 })
        heard = heard + fade + (try record(100))
        #expect(isLevel(heard, 0, 0.5))

        try await ready(player)
        player.next()
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0.3, 0.3))
        for (track, levels) in [("right", (0, 0.5)), ("left", (0.5, 0))]
            as [(String, (Float, Float))]
        {
            player.previous()
            #expect(player.track?.name == track)
            try await ready(player)
            heard = heard + (try record(second + 100))
            #expect(isLevel(heard, levels.0, levels.1))
        }
        #expect(!player.hasPrevious)
        player.previous()
        #expect(player.track?.name == "left")
        heard = heard + (try record(1_000))
        #expect(isLevel(heard, 0.5, 0))
        #expect(heard.largestStep < click)
    }

    /// Whatever plays there: the fade at the end of a track, or the one of a press.
    @Test func aSecondPressDuringAFadeActsAtOnce() async throws {
        // The third one is not heard, so what is left of the other two is.
        let player = try await open([
            Self.tone("left", 0.5, 0, seconds: 6), right, Self.tone("silent", 0, 0),
        ])
        player.play()
        try await ready(player)
        var heard = try record(4 * second)  // a third of a fade of 3 seconds
        try await until { player.track?.name == "right" }
        try await ready(player)
        #expect(heard.levels.allSatisfy { $0 > 0.2 })

        player.next()
        #expect(player.track?.name == "silent")
        let after = try record(second)
        heard = heard + after
        #expect(heard.largestStep < click)
        #expect(after.levels.allSatisfy { $0 < 1e-4 })
        #expect(after.left[1_000] < after.left[0])
    }

    @Test func nextTwiceQuicklyEndsOnTheSecondTrack() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        var heard = try record(second)
        player.next()
        player.next()
        #expect(player.track?.name == "both")
        try await ready(player)
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.largestStep < click)
        player.previous()
        #expect(player.track?.name == "right")
    }

    /// The player hears of it a moment later, and the press can come before that.
    @Test func aPressJustAfterTheNextTrackHasBegunGoesOnFromThatOne() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right, both])
        player.play()
        try await ready(player)
        _ = try record(3 * second + 100)
        player.next()
        #expect(player.track?.name == "both")
        player.previous()
        #expect(player.track?.name == "right")
        player.previous()
        #expect(player.track?.name == "left")
    }

    /// Each track that was asked for is in the history, whether its file was there in time or not.
    @Test func ofTwentyPressesInASecondNoneIsLostAndTheLastOnePlays() async throws {
        let tracks = (0..<25).map { Self.tone("t\($0)", 0.02 * Float($0), 0.1) }
        let player = try await open(tracks)
        player.play()
        try await ready(player)
        var heard = try record(second)
        for press in 1...20 {
            player.next()
            #expect(player.track?.name == "t\(press)")
            await Task.yield()
            heard = heard + (try record(second / 20))
        }
        try await ready(player)
        heard = heard + (try record(second + soft))

        #expect(isLevel(heard, 0.4, 0.1))
        #expect(heard.largestStep < click)
        #expect(recorder.output.missed == 0)
        for press in (0..<20).reversed() {
            player.previous()
            #expect(player.track?.name == "t\(press)")
        }
        #expect(!player.hasPrevious)
    }

    @Test func aTrackThatComesLateDoesNotStartOnceAnotherWasAskedFor() async throws {
        files.held = ["right"]
        let player = try await open([left, right, Self.tone("both", 0.3, 0)])
        player.play()
        try await until { files.asked == ["left", "right"] }
        var heard = try record(second)

        player.next()
        #expect(player.track?.name == "right")
        #expect(player.isPlaying)
        heard = heard + (try record(5_000))
        #expect(isLevel(heard, 0.5, 0))  // the one before plays on until then

        player.next()
        try await ready(player)
        files.held = []
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0.3, 0))
        #expect(heard.right.allSatisfy { $0 == 0 })
        #expect(heard.largestStep < click)
    }

    @Test func backBeforeTheNextTrackHasComeTheFirstPlaysOnAsIfNothingWas() async throws {
        files.held = ["right"]
        let player = try await open([left, right])
        player.play()
        try await until { files.asked == ["left", "right"] }
        _ = try record(second)

        player.next()
        player.previous()
        files.held = []
        try await ready(player)
        let after = try record(2 * second)
        #expect(player.track?.name == "left")
        #expect(after.left.allSatisfy { $0 == 0.5 })
        #expect(after.right.allSatisfy { $0 == 0 })
    }

    // MARK: Pause

    @Test func pauseDuringAFadeHoldsItAndPlayGoesOnWithIt() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right])
        player.play()
        try await ready(player)
        let before = try record(4 * second)
        player.pause()
        _ = try record(3 * second)
        player.play()
        let after = try record(2 * second)

        let place = second + soft + soft  // in a fade of 3 seconds, out and in again
        let angle = .pi / 2 * Double(place) / Double(3 * second)
        #expect(abs(Double(after.left[soft]) - 0.5 * cos(angle)) < 1e-4)
        #expect(abs(Double(after.right[soft]) - 0.5 * sin(angle)) < 1e-4)
        #expect(isLevel(after, 0, 0.5))
        #expect(before.levels[1] > 0.2)
    }

    @Test func pauseAndPlayWhileATrackIsOnItsWayStartItOnceAndPauseKeepsItQuiet() async throws {
        files.held = ["left"]
        let player = try await open([left])
        player.play()
        try await until { files.asked == ["left"] }
        player.pause()
        player.play()
        player.pause()
        files.held = []
        try await until { player.isOpen }
        #expect(try record(5_000).left.allSatisfy { $0 == 0 })

        player.play()
        try await ready(player)
        let heard = try record(5_000)
        #expect(isLevel(heard, 0.5, 0))
        #expect(heard.left.allSatisfy { $0 <= 0.5 })
    }

    @Test(arguments: [0, 5_000])
    func nextWhilePausedStaysPausedAndTheOldTrackIsNotHeardAgain(after frames: Int) async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        var heard = try record(second)
        player.pause()
        heard = heard + (try record(frames))

        player.next()
        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
        heard = heard + (try record(5_000))
        #expect(isLevel(heard, 0, 0))
        #expect(heard.right.allSatisfy { $0 == 0 })

        player.play()
        try await ready(player)
        let after = try record(5_000)
        #expect(after.left.allSatisfy { $0 == 0 })
        #expect(isLevel(after, 0, 0.5))
        #expect((heard + after).largestStep < click)
    }

    // MARK: Tracks that cannot be played

    @Test func aTrackThatCannotBePlayedIsPassedOver() async throws {
        let last = Self.tone("last", 0.5, 0.3)
        let player = try await open([left, right, both, last])
        try FileManager.default.removeItem(at: folder.audio(of: left))
        try Data("no audio".utf8).write(to: folder.audio(of: both))
        player.play()
        try await ready(player)
        #expect(player.track?.name == "right")
        #expect(isLevel(try record(5_000), 0, 0.5))

        player.next()
        try await ready(player)
        #expect(player.track?.name == "last")
        #expect(isLevel(try record(2 * second), 0.5, 0.3))
        #expect(!player.isBroken)
        player.previous()
        #expect(player.track?.name == "right")
    }

    @Test func whenNoTrackCanBePlayedItSaysSoAndStandsPausedAndPlayTriesAgain() async throws {
        let tracks = [left, right, both]
        let player = try await open(tracks)
        let library = folder.url.appending(path: "library")
        let away = folder.url.appending(path: "away")
        try FileManager.default.moveItem(at: library, to: away)

        player.play()
        try await until { player.isBroken }
        #expect(!player.isPlaying)
        #expect(player.track != nil)
        #expect(files.asked.sorted() == ["both", "left", "right"])  // each once, and no more
        try await Task.sleep(for: .milliseconds(50))
        #expect(files.asked.count == 3)

        try FileManager.default.moveItem(at: away, to: library)
        player.play()
        #expect(!player.isBroken)
        try await ready(player)
        #expect(try record(5_000).levels.max() ?? 0 > 0.29)
    }

    @Test func whenTheNewSelectionCannotBePlayedTheTrackBeforeFadesOutAndIsNotHeardAgain()
        async throws
    {
        let steady = Self.tone("right", 0, 0.5, mood: "Steady")
        let player = try await open([left, steady], selection: "mood = 'Calm'")
        player.play()
        try await ready(player)
        var heard = try record(second)
        let away = folder.url.appending(path: "away.flac")
        try FileManager.default.moveItem(at: folder.audio(of: steady), to: away)

        player.choose(.tracks(mood: "Steady"))
        try await until { player.isBroken }
        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0, 0))
        try await until {
            _ = try record(soft)
            return !recorder.isRunning
        }

        try FileManager.default.moveItem(at: away, to: folder.audio(of: steady))
        player.play()
        try await ready(player)
        let after = try record(5_000)
        #expect(after.left.allSatisfy { $0 == 0 })
        #expect(isLevel(after, 0, 0.5))
        #expect((heard + after).largestStep < click)
    }

    // MARK: The selection

    @Test func anotherSelectionFadesToAnotherTrackInASecondAndIsSaved() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady"), both])
        #expect(player.selection == .everything)
        #expect(player.library.count(of: .tracks(mood: "Steady")) == 1)
        player.play()
        try await ready(player)
        var heard = try record(second)

        player.choose(.tracks(mood: "Steady"))
        #expect(player.selection.label == "Steady")
        #expect(player.track?.name == "right")
        try await ready(player)
        let fade = try record(second)
        #expect(zip(fade.left, fade.right).allSatisfy { abs($0 * $0 + $1 * $1 - 0.25) < 1e-4 })
        heard = heard + fade + (try record(100))
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
        try await until { !player.selections.isSaving }
        #expect(player.notSaved == nil)
        #expect(try folder.value("SELECT mood FROM player") == "Steady")

        // The history is the one of the sitting, not of the selection.
        player.previous()
        #expect(player.track?.name == "left")

        let again = await start()
        #expect(again.selection == .tracks(mood: "Steady"))
        #expect(again.track?.name == "right")
        #expect(!again.isPlaying)
    }

    @Test func aTrackThatIsInTheNewSelectionTooFadesToAnotherOneAllTheSame() async throws {
        let player = try await open([
            left, right, Self.tone("both", 0.3, 0.3, category: "Cinematic"),
        ])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.choose(.tracks(category: "Electronic"))
        #expect(player.track?.name == "right")
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0, 0.5))
    }

    @Test func theOnlyTrackOfTheNewSelectionPlaysOnWhenItIsTheOneThatPlays() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.choose(.tracks(mood: "Calm"))
        try await ready(player)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
    }

    @Test func theCurrentSelectionChosenAgainChangesNothing() async throws {
        let player = try await open([left, right])
        player.choose(.everything)
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        #expect(!player.selections.isSaving)
    }

    @Test func aSelectionChosenWhilePausedShowsItsTrackAndStaysPaused() async throws {
        let player = try await open([
            left, Self.tone("both", 0.3, 0.3, category: "Cinematic"),
        ])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.pause()
        _ = try record(soft)
        player.choose(.tracks(category: "Cinematic"))
        #expect(player.track?.name == "both")
        #expect(!player.isPlaying)
        #expect(try record(5_000).left.allSatisfy { $0 == 0 })

        player.play()
        try await ready(player)
        let heard = try record(5_000)
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.left.allSatisfy { $0 < 0.301 })
    }

    @Test func aNextTrackThatAlreadyWaitsGivesWayWhenItIsNotInTheNewSelection() async throws {
        let player = try await open([
            Self.tone("left", 0.5, 0, seconds: 6), Self.tone("right", 0, 0.5, mood: "Steady"),
            Self.tone("both", 0.3, 0),
        ])
        player.play()
        try await ready(player)
        var heard = try record(second)
        player.choose(.tracks(category: "Electronic", mood: "Calm"))
        #expect(player.track?.name == "both")
        try await ready(player)
        heard = heard + (try record(6 * second))
        #expect(isLevel(heard, 0.3, 0))
        #expect(heard.right.allSatisfy { $0 == 0 })
    }

    @Test func ofQuickChoicesTheLastIsSaved() async throws {
        let player = try await open([left, right])
        for selection in [
            .favourites, .tracks(mood: "Calm"), .everything, .tracks(mood: "Driving"),
        ]
            as [Selection]
        {
            player.choose(selection)
            await Task.yield()
        }
        try await until { !player.selections.isSaving }
        #expect(try folder.value("SELECT favourites || mood FROM player") == "0Driving")
    }

    @Test func aSelectionThatCannotBeSavedPlaysAllTheSameAndThatIsTold() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])
        try folder.run("UPDATE meta SET schema_version = 4")
        player.play()
        try await ready(player)
        _ = try record(second)
        player.choose(.tracks(mood: "Steady"))
        try await until { player.notSaved != nil }
        #expect(player.notSaved == .otherVersion(4))
        #expect(try folder.value("SELECT mood IS NULL FROM player") == "1")
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0, 0.5))

        // It is still not saved when the pulse is, later.
        try folder.run("UPDATE meta SET schema_version = 3")
        player.setPulse(.low)
        try await until { !player.pulses.isSaving }
        #expect(player.notSaved == .otherVersion(4))
        player.choose(.everything)
        try await until { !player.selections.isSaving }
        #expect(player.notSaved == nil)
    }

    @Test func aSavedSelectionWhoseCategoryIsGoneFallsBackToWhatThereIs() async throws {
        let player = try await open(
            [left, Self.tone("both", 0.3, 0.3, mood: "Steady")],
            selection: "category = 'Polka', mood = 'Steady'")
        #expect(player.selection == .tracks(mood: "Steady"))
        #expect(player.track?.name == "both")
    }

    @Test func whenNothingMatchesTheNearestAndTheWiderSelectionAreOfferedAndCanBePlayed()
        async throws
    {
        let player = try await open(
            [
                Self.tone("left", 0.5, 0, category: "Classical"),
                Self.tone("right", 0, 0.5, category: "Classical", mood: "Steady"),
            ], selection: "category = 'Classical', mood = 'Driving'")
        #expect(player.track == nil)
        #expect(player.library.count(of: player.selection) == 0)
        #expect(player.instead.map(\.label) == ["Classical · Steady", "Classical"])
        player.play()
        player.next()
        player.previous()
        #expect(!player.isPlaying)

        player.choose(player.instead[0])
        player.play()
        #expect(player.track?.name == "right")
        #expect(player.instead.isEmpty)
        try await ready(player)
        #expect(isLevel(try record(5_000), 0, 0.5))
    }

    @Test func aSelectionWithoutATrackLetsTheCurrentOnePlayToItsEndAndThenNothingMatches()
        async throws
    {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 3), right])
        player.play()
        try await ready(player)
        var heard = try record(second)
        player.choose(.favourites)
        #expect(player.track?.name == "left")
        #expect(player.isPlaying)
        heard = heard + (try record(second))
        #expect(heard.levels[0] > 0.3)
        heard = heard + (try record(second + 100))
        #expect(heard.right.allSatisfy { $0 == 0 })
        #expect(heard.largestStep < click)
        try await until { !player.isPlaying }
        #expect(player.track == nil)
        #expect(!player.isBroken)
        #expect(player.instead == [.everything])
        try await until {
            _ = try record(soft)
            return !recorder.isRunning
        }
    }

    // MARK: The session clock

    @Test func theClockCountsWhatSoundsNoWaitNoPauseAndAFadeOnce() async throws {
        files.held = ["left"]
        let player = try await open([
            Self.tone("left", 0.5, 0, seconds: 2.5), Self.tone("right", 0, 0.5, seconds: 2.5),
        ])
        #expect(player.clock == "0:00:00")
        player.play()
        try await until { files.asked == ["left"] }
        _ = try record(3 * second)
        #expect(player.played == 0)

        files.held = []
        try await ready(player)
        _ = try record(2 * second)  // in the middle of a fade
        try await ready(player)
        _ = try record(second + 5_000)
        player.pause()
        _ = try record(5 * second)
        try await until { !recorder.isRunning }
        try await until { player.played == 3 }
        #expect(player.clock == "0:00:03")
        #expect(recorder.output.sounded == 3 * second + 5_000 + soft)
    }

    @Test func aSittingEndsAfter30MinutesPausedAndANewOneHasANewHistory() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(2 * second)
        player.next()
        try await ready(player)
        _ = try record(2 * second)
        player.pause()
        _ = try record(soft)
        try await until { !recorder.isRunning && player.played == 4 }

        time.pass(.seconds(29 * 60))
        await settle()
        #expect(player.played == 4)
        #expect(player.hasPrevious)
        time.pass(.seconds(60))
        try await until { player.played == 0 }
        #expect(!player.hasPrevious)
        player.previous()
        #expect(player.track?.name == "right")

        player.play()
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0, 0.5))
        try await until { player.played >= 1 }
        player.next()
        #expect(player.hasPrevious)
    }

    @Test func whatPlaysForAnHourIsOneSitting() async throws {
        let player = try await open([left])
        player.play()
        try await ready(player)
        for quarter in 1...4 {
            time.pass(.seconds(15 * 60))
            _ = try record(second + 1_000)
            try await until { player.played == quarter }
        }
    }

    /// Whatever is about to run has run.
    private func settle() async {
        for _ in 0..<100 { await Task.yield() }
    }
}
