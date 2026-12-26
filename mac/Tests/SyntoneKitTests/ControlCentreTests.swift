import MediaPlayer
import Testing

@testable import SyntoneKit

/// The media keys, the buttons of headphones and Control Centre: what a press does, and what is shown.
@MainActor @Suite final class ControlCentreTests: PlayerSuite {
    /// Control Centre, as far as the app sees it.
    final class TestCentre: MediaCentre {
        var onCommand: (ControlCentre.Command) -> Void = { _ in }
        private(set) var allowed: Set<ControlCentre.Command> = []
        /// All that was told, one after the other.
        private(set) var told: [ControlCentre.Shown?] = []

        func allow(_ commands: Set<ControlCentre.Command>) { allowed = commands }
        func show(_ playing: ControlCentre.Shown?) { told.append(playing) }
    }

    let centre = TestCentre()

    private var shown: ControlCentre.Shown? { centre.told.last ?? nil }

    private func opened(_ tracks: [TestTrack]) async throws -> (Player, ControlCentre) {
        let player = try await open(tracks)
        let control = ControlCentre(for: player, on: centre, time: time.time)
        try await until { shown?.name == player.track?.name }
        return (player, control)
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
        let (player, control) = try await opened([left, right])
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
        withExtendedLifetime(control) {}
    }

    @Test func whatMakesNoSenseCannotBePressed() async throws {
        let (player, control) = try await opened([])
        await settle()
        #expect(centre.allowed == [])
        #expect(centre.told.allSatisfy { $0 == nil })

        try folder.add(left)
        try await look(player)
        try await until { centre.allowed == [.play, .pause, .toggle, .next] }
        player.next()
        try await until { centre.allowed == Set(ControlCentre.Command.allCases) }
        player.notForMe(left.id)
        try await until { centre.allowed == [] }
        #expect(shown == nil)
        withExtendedLifetime(control) {}
    }

    @Test func itIsToldTheNameTheLengthThePlaceAndWhetherItPlays() async throws {
        let (player, control) = try await opened([left, right])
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
        withExtendedLifetime(control) {}
    }

    @Test func itIsToldAtAChangeAndNotWhileThePlaceMovesOnByItself() async throws {
        let (player, control) = try await opened([left, right])
        player.play()
        try await ready(player)
        try await told(player)
        let before = centre.told.count

        try await hear(20)

        try await until { player.played == 20 }
        await settle()
        #expect(centre.told.count == before)
        withExtendedLifetime(control) {}
    }

    @Test func whenTheSoundHasWaitedThePlaceIsToldAgain() async throws {
        let (player, control) = try await opened([left, right])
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
        withExtendedLifetime(control) {}
    }

    @Test func duringACrossfadeItShowsTheTrackThatTheAppShows() async throws {
        let (player, control) = try await opened([Self.tone("left", 0.5, 0, seconds: 10), right])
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
        withExtendedLifetime(control) {}
    }

    @Test func aNewNameIsToldToo() async throws {
        let (player, control) = try await opened([left, right])
        try folder.run("UPDATE verdicts SET own_name = 'Rain' WHERE track = '\(left.id)'")
        try await look(player)
        try await until { shown?.name == "Rain" }
        withExtendedLifetime(control) {}
    }

    /// Not what is shown there: whoever sits at this Mac would see it.
    @Test func macOSKnowsWhatCanBePressed() {
        let system = SystemMediaCentre()
        let center = MPRemoteCommandCenter.shared()
        #expect(!center.playCommand.isEnabled && !center.previousTrackCommand.isEnabled)

        system.allow([.play, .pause, .toggle, .next])

        #expect(center.playCommand.isEnabled && center.pauseCommand.isEnabled)
        #expect(center.togglePlayPauseCommand.isEnabled && center.nextTrackCommand.isEnabled)
        #expect(!center.previousTrackCommand.isEnabled)
        #expect(!center.changePlaybackPositionCommand.isEnabled)
        system.allow([])
    }
}
