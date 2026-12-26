import Foundation
import SyntoneKit
import Testing

/// What the app plays is what `docs/library.md` says.
@Suite struct LibraryTests {
    @Test func theTracksToPlayAreThoseThatAreMeasuredAndNotNotForMe() async throws {
        let folder = try MusicFolder(
            sampleWith: """
                UPDATE tracks SET length = NULL, sample_rate = NULL, beats = NULL
                WHERE id = '20260301-090500-cinematic'
                """)

        let tracks = try await LibraryFile(in: folder.url).read()

        #expect(
            tracks.map(\.id).sorted() == [
                "20260301-090000-electronic", "20260301-090100-electronic",
                "20260301-090200-classical", "20260301-090400-electronic",
                "20260301-090600-cinematic",
            ])
    }

    @Test func aTrackHasAllThatIsShownAndHeardOfIt() async throws {
        let folder = try MusicFolder(sampleWith: "")

        let tracks = try await LibraryFile(in: folder.url).read()

        let named = try #require(tracks.first { $0.id == "20260301-090200-classical" })
        #expect(named.name == "Rain on the roof")  // its own name, not the one it was given
        #expect(named.category == "Classical")
        #expect(named.mood == "Calm")
        #expect(!named.isLiked)
        #expect(named.length == 14)
        #expect(named.loudness == -20)
        #expect(named.tempo == 90)
        #expect(named.beats.count == 20)
        #expect(named.beats.prefix(3) == [0.52, 1.1867, 1.8533])

        let liked = try #require(tracks.first { $0.id == "20260301-090100-electronic" })
        #expect(liked.name == "Faded Rainfall")
        #expect(liked.isLiked)

        let new = try #require(tracks.first { $0.id == "20260301-090600-cinematic" })
        #expect(!new.isLiked)  // nothing was said of it yet: it has no verdict
        #expect(new.beats.isEmpty)
        #expect(new.tempo == nil)
    }

    @Test func silenceHasNoLoudness() async throws {
        let folder = try MusicFolder(sampleWith: "UPDATE tracks SET loudness = NULL")

        let tracks = try await LibraryFile(in: folder.url).read()

        #expect(tracks.allSatisfy { $0.loudness == nil })
    }

    @Test func noFileIsAnEmptyLibraryAndNoneIsMade() async throws {
        let folder = try MusicFolder()
        let nowhere = folder.url.appending(path: "nowhere")

        #expect(try await LibraryFile(in: folder.url).read().isEmpty)
        #expect(try await LibraryFile(in: nowhere).read().isEmpty)

        #expect(try folder.names() == [])
    }

    @Test func aLibraryThatIsMadeLaterIsReadThen() async throws {
        let folder = try MusicFolder(sampleWith: "")
        let away = folder.url.appending(path: "away.db")
        try FileManager.default.moveItem(at: folder.database, to: away)
        let library = LibraryFile(in: folder.url)
        #expect(try await library.read().isEmpty)

        try FileManager.default.moveItem(at: away, to: folder.database)

        #expect(try await library.read().count == 6)
    }

    @Test func whatTheOtherAppWroteIsInTheNextRead() async throws {
        let folder = try MusicFolder(sampleWith: "")
        let library = LibraryFile(in: folder.url)
        #expect(try await library.read().count == 6)

        try folder.run("DELETE FROM tracks WHERE category = 'Cinematic'")

        #expect(try await library.read().count == 4)
    }

    @Test(arguments: [2, 4]) func anotherVersionIsToldAndNotRead(version: Int) async throws {
        let folder = try MusicFolder(sampleWith: "UPDATE meta SET schema_version = \(version)")
        let before = try Data(contentsOf: folder.database)

        let refusal = await #expect(throws: LibraryRefusal.self) {
            try await LibraryFile(in: folder.url).read()
        }

        #expect(refusal == .otherVersion(version))
        #expect(try #require(refusal).message.contains("version \(version)"))
        #expect(try Data(contentsOf: folder.database) == before)
    }

    @Test func aVersionThatChangesWhileTheLibraryIsOpenIsToldToo() async throws {
        let folder = try MusicFolder(sampleWith: "")
        let library = LibraryFile(in: folder.url)
        _ = try await library.read()

        try folder.run("UPDATE meta SET schema_version = 4; DROP TABLE verdicts")

        await #expect(throws: LibraryRefusal.otherVersion(4)) { try await library.read() }
    }

    @Test func aFileThatIsNoLibraryIsToldAndLeftAsItIs() async throws {
        let text = try MusicFolder()
        try Data(String(repeating: "no database\n", count: 100).utf8).write(to: text.database)
        let other = try MusicFolder()
        try other.run("CREATE TABLE songs (name TEXT)")

        for folder in [text, other] {
            let before = try Data(contentsOf: folder.database)
            await #expect(throws: LibraryRefusal.notALibrary) {
                try await LibraryFile(in: folder.url).read()
            }
            #expect(try Data(contentsOf: folder.database) == before)
        }
    }

    @Test func theAudioOfATrackIsInTheFolderByItsId() async throws {
        let folder = try MusicFolder(sampleWith: "")
        let library = LibraryFile(in: folder.url)
        let track = try #require(try await library.read().min { $0.id < $1.id })

        let audio = library.audio(of: track)

        #expect(audio == folder.url.appending(path: "library/20260301-090000-electronic.flac"))
    }
}
