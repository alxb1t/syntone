import MediaPlayer
import Testing

@testable import SyntoneKit

/// The media keys, the buttons of headphones and Control Centre: what a press does, and what is shown.
@MainActor @Suite final class ControlCentreTests: PlayerSuite {
    /// Control Centre, as far as the app sees it.
    final class TestCentre: MediaCentre {
        var onCommand: (ControlCentre.Command) -> Void = { _ in }
        var onPlace: (Double) -> Void = { _ in }
        private(set) var allowed: Set<ControlCentre.Command> = []
        /// Whether the place can be moved there.
        private(set) var hasPlace = false
        /// All that was told, one after the other.
        private(set) var told: [ControlCentre.Shown?] = []

        func allow(_ commands: Set<ControlCentre.Command>, place: Bool) {
            (allowed, hasPlace) = (commands, place)
        }
        func show(_ playing: ControlCentre.Shown?) { told.append(playing) }
    }

    let centre = TestCentre()
    private var control: ControlCentre?
    private let stairs = PlayerSuite.stairs

    private var shown: ControlCentre.Shown? { centre.told.last ?? nil }

    private func opened(_ tracks: [TestTrack]) async throws -> Player {
        let player = try await open(tracks)
        control = ControlCentre(for: player, on: centre, time: time.time)
        try await until { shown?.name == player.track?.name }
        return player
    }

    /// Whatever has changed was told.
    private func told(_ player: Player) async throws {
        try await until {
            shown?.name == player.track?.name && shown?.isPlaying ?? false == player.isPlaying
        }
    }

    /// Of a track that plays so many seconds pass, for the ear and for the clock.
    private func hear(_ seconds: Int) async throws {
        for _ in 0..<seconds {
            time.pass(.seconds(1))
            _ = try record(second)
            await settle()
        }
    }

    @Test func eachCommandDoesWhatItsButtonInTheWindowDoes() async throws {
        let player = try await opened([left, right])
        #expect(!player.isPlaying)

        centre.onCommand(.play)
        #expect(player.isPlaying)
        centre.onCommand(.play)
        #expect(player.isPlaying)
        try await ready(player)
        #expect(isLevel(try record(second), 0.5, 0))
        centre.onCommand(.pause)
        #expect(!player.isPlaying)
        centre.onCommand(.toggle)
        #expect(player.isPlaying)
        centre.onCommand(.toggle)
        #expect(!player.isPlaying)
        centre.onCommand(.next)
        #expect(player.track?.name == "right")
        centre.onCommand(.previous)
        #expect(player.track?.name == "left")
    }

    @Test func whatMakesNoSenseCannotBePressed() async throws {
        let player = try await opened([])
        await settle()
        #expect(centre.allowed == [])
        #expect(!centre.hasPlace)
        #expect(centre.told.allSatisfy { $0 == nil })

        try folder.add(left)
        try await look(player)
        try await until { centre.allowed == [.play, .pause, .toggle, .next] }
        #expect(centre.hasPlace)
        player.next()
        try await until { centre.allowed == Set(ControlCentre.Command.allCases) }
        #expect(centre.hasPlace)
        player.notForMe(left.id)
        try await until { centre.allowed == [] }
        #expect(!centre.hasPlace)
        #expect(shown == nil)
    }

    @Test func aPlaceThatIsAskedForThereMovesTheSoundThere() async throws {
        let player = try await opened([stairs, right])
        player.play()
        try await ready(player)
        try await hear(3)
        #expect(player.place == 3)

        centre.onPlace(29.5)

        try await ready(player)
        #expect(player.track?.name == "stairs")
        #expect(player.isPlaying)
        // With the next sample it is at 29.5 seconds: the level of the ten seconds from 30 on comes half a
        // second later, to the sample.
        let heard = try record(second / 2 + 1)
        #expect(heard.left.prefix(9_600).largestStep < click)
        #expect(abs(heard.left[second / 2 - 1] - 0.3) < 1e-4)
        #expect(abs(heard.left[second / 2] - 0.4) < 1e-4)
    }

    @Test func thePlaceThatIsToldFollowsAMove() async throws {
        let player = try await opened([left, right])
        player.play()
        try await ready(player)
        try await told(player)
        try await hear(3)

        centre.onPlace(30)
        #expect(shown == .init(name: "left", length: 60, isPlaying: true, place: 30))
        try await ready(player)
        try await hear(2)
        player.pause()
        try await told(player)
        #expect(shown == .init(name: "left", length: 60, isPlaying: false, place: 32))

        centre.onPlace(10)
        #expect(shown == .init(name: "left", length: 60, isPlaying: false, place: 10))
        player.play()
        try await told(player)
        #expect(shown == .init(name: "left", length: 60, isPlaying: true, place: 10))
        try await ready(player)
        try await hear(2)

        player.next()
        try await told(player)
        #expect(shown == .init(name: "right", length: 60, isPlaying: true, place: 0))
        try await ready(player)
    }

    @Test func aMoveThatNobodyAskedForThereIsToldToo() async throws {
        let player = try await opened([left, right])
        player.seek(to: 20)
        try await until { shown?.place == 20 }
        #expect(shown?.isPlaying == false)

        player.play()
        try await ready(player)
        try await told(player)
        try await hear(2)
        let before = centre.told.count
        player.seek(to: 40)
        try await until { centre.told.count > before }
        #expect(shown == .init(name: "left", length: 60, isPlaying: true, place: 40))
        try await ready(player)
        await settle()
        #expect(centre.told.count == before + 1)
    }

    @Test func aPlaceBeyondTheEndOfTheTrackIsHeldToIt() async throws {
        let player = try await opened([stairs, right])
        player.play()
        try await ready(player)
        try await told(player)
        try await hear(3)

        centre.onPlace(100)

        // Wherever a track begins it has 8 seconds at least, for its two fades.
        #expect(shown == .init(name: "stairs", length: 60, isPlaying: true, place: 52))
        try await ready(player)
        try await hear(1)
        #expect(isLevel(try record(soft), 0.6, 0))

        // Asked for again, it is told again where the track is: it is not where the bar was let go.
        let before = centre.told.count
        centre.onPlace(100)
        #expect(centre.told.count == before + 1)
        #expect(shown?.place == 52)
        try await ready(player)

        // It ends as ever: after 4 seconds the next one begins, and is the one that is shown.
        _ = try record(4 * second + 1_000)
        try await until { player.track?.name == "right" }
        try await told(player)
        #expect(shown?.length == 60)
        #expect(shown?.place ?? 1 < 0.1)
        try await ready(player)

        centre.onPlace(-5)
        #expect(shown == .init(name: "right", length: 60, isPlaying: true, place: 0))
        try await ready(player)
    }

    @Test func withoutATrackAPlaceThatIsAskedForChangesNothing() async throws {
        let player = try await opened([])
        await settle()
        centre.onPlace(10)
        await settle()
        #expect(player.place == 0)
        #expect(centre.told.allSatisfy { $0 == nil })
    }

    @Test func itIsToldTheNameTheLengthThePlaceAndWhetherItPlays() async throws {
        let player = try await opened([left, right])
        #expect(shown == .init(name: "left", length: 60, isPlaying: false, place: 0))

        player.play()
        try await ready(player)
        try await told(player)
        try await hear(3)
        player.pause()
        try await told(player)
        #expect(shown == .init(name: "left", length: 60, isPlaying: false, place: 3))
        player.play()
        try await told(player)
        #expect(shown == .init(name: "left", length: 60, isPlaying: true, place: 3))
        player.next()
        try await told(player)
        #expect(shown == .init(name: "right", length: 60, isPlaying: true, place: 0))
    }

    @Test func itIsToldAtAChangeAndNotWhileThePlaceMovesOnByItself() async throws {
        let player = try await opened([left, right])
        player.play()
        try await ready(player)
        try await told(player)
        let before = centre.told.count

        try await hear(20)

        try await until { player.played == 20 }
        await settle()
        #expect(centre.told.count == before)
    }

    @Test func whenTheSoundHasWaitedThePlaceIsToldAgain() async throws {
        let player = try await opened([left, right])
        player.play()
        try await ready(player)
        try await told(player)
        try await hear(3)
        let before = centre.told.count

        time.pass(.seconds(5))  // for other loudspeakers, say
        try await hear(2)

        try await until { centre.told.count > before }
        #expect(abs((shown?.place ?? 0) - 4) <= 1)
        #expect(shown?.isPlaying == true)
        await settle()
        #expect(centre.told.count == before + 1)
    }

    @Test func duringACrossfadeItShowsTheTrackThatTheAppShows() async throws {
        let player = try await opened([Self.tone("left", 0.5, 0, seconds: 10), right])
        player.play()
        try await ready(player)
        try await hear(5)
        #expect(player.track?.name == "left")
        _ = try record(second + 1_000)
        try await until { player.track?.name == "right" }
        try await told(player)
        #expect(shown?.length == 60)
        #expect(shown?.place ?? 1 < 0.1)
        #expect(
            isLevel(
                try record(second), 0.5 * cos(.pi / 2 * 49 / 192), 0.5 * sin(.pi / 2 * 49 / 192)))
    }

    @Test func aNewNameIsToldToo() async throws {
        let player = try await opened([left, right])
        try folder.run("UPDATE verdicts SET own_name = 'Rain' WHERE track = '\(left.id)'")
        try await look(player)
        try await until { shown?.name == "Rain" }
    }

    /// Not what is shown there: whoever sits at this Mac would see it.
    @Test func macOSKnowsWhatCanBePressed() {
        let system = SystemMediaCentre()
        let center = MPRemoteCommandCenter.shared()
        #expect(!center.playCommand.isEnabled && !center.previousTrackCommand.isEnabled)

        #expect(!center.changePlaybackPositionCommand.isEnabled)

        system.allow([.play, .pause, .toggle, .next], place: true)

        #expect(center.playCommand.isEnabled && center.pauseCommand.isEnabled)
        #expect(center.togglePlayPauseCommand.isEnabled && center.nextTrackCommand.isEnabled)
        #expect(!center.previousTrackCommand.isEnabled)
        #expect(center.changePlaybackPositionCommand.isEnabled)
        system.allow([], place: false)
        #expect(!center.playCommand.isEnabled)
        #expect(!center.changePlaybackPositionCommand.isEnabled)
    }
}
