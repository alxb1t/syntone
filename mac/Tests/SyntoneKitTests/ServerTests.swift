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
        recorder = Recorder()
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

    /// The whole way: from a press in the Mac app to the page, which nobody touches. The third like is the
    /// first one again for whoever remembers what the library was like.
    @Test func aLikeOfTheMacAppShowsOnAnOpenPageOfTheWebApp() async throws {
        try folder.addLibrary()
        let server = try await Server(in: folder.url)
        let player = await start()
        let track = try #require(track(player, classical))
        let page = try OpenPage(of: server, showing: track.name)
        var shown = [track.isLiked]
        try await until { try page.likes() == shown }

        for _ in 1...3 {
            shown.append(!shown.last!)
            player.setLiked(shown.last!, of: classical)
            try await until { try page.likes() == shown }
        }
        #expect(player.tracksNotSaved.isEmpty)
    }

    @Test func theLibraryThatTheServerMakesTurnsUp() async throws {
        let player = await start()
        #expect(player.isLoaded && player.library == .empty)

        let server = try await Server(in: folder.url)

        try await until { player.library.categories.count == 3 }
        #expect(player.refusal == nil)
        try await server.ask("PUT", "api/moods/Calm/pulse", "\"High\"")
        player.choose(.favourites)
        try await until { !player.isSaving }
        try await until { player.library.pulses["Calm"] == .high }
        #expect(player.notSaved == nil)
    }

    /// The tables of the version before are those of today, but for the pulse.
    @Test func whileTheLibraryIsOldItSaysSoAndAfterTheUpgradeOfTheServerItIsThere() async throws {
        try folder.addLibrary()
        try folder.run(
            """
            ALTER TABLE moods DROP COLUMN pulse;
            ALTER TABLE player ADD COLUMN pulse TEXT NOT NULL DEFAULT 'High';
            UPDATE meta SET schema_version = 3
            """)
        let player = await start()
        #expect(player.refusal == .otherVersion(3))
        #expect(player.library == .empty)

        let server = try await Server(in: folder.url)

        try await until { player.refusal == nil && player.library.tracks.count == 6 }
        player.setLiked(true, of: classical)
        try await until { !player.isSaving }
        #expect(try await server.tracks().first { $0.id == classical }?.liked == true)
    }

    // MARK: The server of these tests

    @Test func aServerThatCannotStartIsToldWithWhatItSaid() async throws {
        let failure = await #expect(throws: Server.NotThere.self) {
            _ = try await Server(in: folder.url, command: "no-such-program")
        }
        #expect(failure?.description.contains("no-such-program: command not found") == true)
    }

    @Test func aServerThatNeverSaysWhereItIsIsNotWaitedForForGood() async throws {
        let failure = await #expect(throws: Server.NotThere.self) {
            _ = try await Server(
                in: folder.url, command: "sleep 3600", patience: .milliseconds(200))
        }
        #expect(failure?.description.contains("no server after") == true)
    }
}
