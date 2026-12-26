import Foundation
import Testing

@testable import SyntoneKit

/// The Mac app and the real server on one library, both open. The time is the real one here: how long
/// it takes at most is in `OtherAppTests`.
@MainActor @Suite final class ServerTests {
    let folder: MusicFolder
    let recorder: Recorder
    let electronic = "20260301-090000-electronic"
    let classical = "20260301-090200-classical"

    init() throws {
        folder = try MusicFolder()
        recorder = try Recorder()
    }

    private func start() async -> Player {
        let player = Player(
            library: LibraryFile(in: folder.url), output: recorder.output, defaults: folder.defaults
        )
        await player.load()
        return player
    }

    private func track(_ player: Player, _ id: String) -> Track? {
        player.library.tracks.first { $0.id == id }
    }

    @Test func whatEitherAppSaysOfATrackShowsInTheOther() async throws {
        try folder.addLibrary()
        let server = try await Server(in: folder.url)
        let player = await start()
        player.choose(.everything)
        try await until { !player.isSaving }

        // From the server to the Mac app.
        try await server.ask("PUT", "api/tracks/\(electronic)/liked", "true")
        try await until { track(player, electronic)?.isLiked == true }
        try await server.ask("PUT", "api/tracks/\(electronic)/name", "\"Rain\"")
        try await until { track(player, electronic)?.name == "Rain" }
        try await server.ask("PUT", "api/tracks/\(classical)/not-for-me")
        try await until { track(player, classical) == nil }
        try await server.ask("DELETE", "api/tracks/\(classical)/not-for-me")
        try await until { track(player, classical) != nil }

        // And back.
        player.setLiked(true, of: classical)
        player.setLiked(false, of: electronic)
        try await until { !player.isSaving }
        var tracks = try await server.tracks()
        #expect(tracks.first { $0.id == classical }?.liked == true)
        #expect(tracks.first { $0.id == electronic }?.liked == false)
        player.notForMe(classical)
        try await until { !player.isSaving }
        tracks = try await server.tracks()
        #expect(!tracks.isEmpty && !tracks.contains { $0.id == classical })
        #expect(player.tracksNotSaved.isEmpty)

        // It is in the list of the web app now, which deletes it for good.
        try await server.ask("DELETE", "api/tracks/\(classical)")
        player.setLiked(true, of: electronic)
        try await until { !player.isSaving }
        #expect(try await server.tracks().first { $0.id == electronic }?.liked == true)
    }

    @Test func theLibraryThatTheServerMakesTurnsUp() async throws {
        let player = await start()
        #expect(player.isLoaded && player.library == .empty)

        let server = try await Server(in: folder.url)

        try await until { player.library.categories.count == 3 }
        #expect(player.refusal == nil)
        try await server.ask("PUT", "api/player/pulse", "\"High\"")
        player.setPulse(.low)
        try await until { !player.isSaving }
        #expect(player.notSaved == nil)
    }

    /// The tables of the version before are those of today without the ones of the sessions.
    @Test func whileTheLibraryIsOldItSaysSoAndAfterTheUpgradeOfTheServerItIsThere() async throws {
        try folder.addLibrary()
        try folder.run(
            """
            DROP TABLE session_steps; DROP TABLE session_tracks; DROP TABLE sessions;
            UPDATE meta SET schema_version = 2
            """)
        let player = await start()
        #expect(player.refusal == .otherVersion(2))
        #expect(player.library == .empty)

        let server = try await Server(in: folder.url)

        try await until { player.refusal == nil && player.library.tracks.count == 6 }
        player.setLiked(true, of: classical)
        try await until { !player.isSaving }
        #expect(try await server.tracks().first { $0.id == classical }?.liked == true)
    }
}
