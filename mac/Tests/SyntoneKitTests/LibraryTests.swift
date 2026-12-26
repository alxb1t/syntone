import Foundation
import Testing

@testable import SyntoneKit

/// What the app plays is what `docs/library.md` says.
@Suite struct LibraryTests {
    let folder: MusicFolder
    let library: LibraryFile

    init() throws {
        folder = try MusicFolder()
        library = LibraryFile(in: folder.url)
    }

    @Test func theTracksToPlayAreThoseThatAreMeasuredAndNotNotForMe() async throws {
        try folder.addLibrary()
        try folder.run(
            """
            UPDATE tracks SET length = NULL, sample_rate = NULL, beats = NULL
            WHERE id = '20260301-090500-cinematic'
            """)

        let tracks = try await library.read().tracks

        #expect(
            tracks.map(\.id) == [  // the newest first
                "20260301-090600-cinematic", "20260301-090400-electronic",
                "20260301-090200-classical", "20260301-090100-electronic",
                "20260301-090000-electronic",
            ])
    }

    @Test func aTrackHasAllThatIsShownAndHeardOfIt() async throws {
        try folder.addLibrary()

        let tracks = try await library.read().tracks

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
        try folder.addLibrary()
        try folder.run("UPDATE tracks SET loudness = NULL")

        let tracks = try await library.read().tracks

        #expect(tracks.allSatisfy { $0.loudness == nil })
    }

    @Test func noFileIsAnEmptyLibraryAndNoneIsMade() async throws {
        let nowhere = folder.url.appending(path: "nowhere")

        #expect(try await library.read() == .empty)
        #expect(try await LibraryFile(in: nowhere).read() == .empty)

        #expect(try folder.names() == [])
    }

    @Test func aLibraryThatIsMadeLaterIsReadThen() async throws {
        try folder.addLibrary()
        let away = folder.url.appending(path: "away.db")
        try FileManager.default.moveItem(at: folder.database, to: away)
        #expect(try await library.read() == .empty)

        try FileManager.default.moveItem(at: away, to: folder.database)

        #expect(try await library.read().tracks.count == 6)
    }

    @Test func whatTheOtherAppWroteIsInTheNextRead() async throws {
        try folder.addLibrary()
        #expect(try await library.read().tracks.count == 6)

        try folder.run("DELETE FROM tracks WHERE category = 'Cinematic'")

        #expect(try await library.read().tracks.count == 4)
    }

    @Test(arguments: [2, 4]) func anotherVersionIsToldAndNotRead(version: Int) async throws {
        try folder.addLibrary()
        try folder.run("UPDATE meta SET schema_version = \(version)")
        let before = try Data(contentsOf: folder.database)

        let refusal = await #expect(throws: LibraryRefusal.self) {
            try await library.read()
        }

        #expect(refusal == .otherVersion(version))
        #expect(try #require(refusal).message.contains("version \(version)"))
        #expect(try Data(contentsOf: folder.database) == before)
    }

    @Test func aVersionThatChangesWhileTheLibraryIsOpenIsToldToo() async throws {
        try folder.addLibrary()
        _ = try await library.read()

        try folder.run("UPDATE meta SET schema_version = 4; DROP TABLE verdicts")

        await #expect(throws: LibraryRefusal.otherVersion(4)) { try await library.read() }
    }

    @Test func aFileThatIsNoDatabaseIsToldAndLeftAsItIs() async throws {
        let text = Data(String(repeating: "no database\n", count: 100).utf8)
        try text.write(to: folder.database)

        await #expect(throws: LibraryRefusal.notALibrary) { try await library.read() }

        #expect(try Data(contentsOf: folder.database) == text)
    }

    @Test func aDatabaseOfSomethingElseIsToldAndLeftAsItIs() async throws {
        try folder.run("CREATE TABLE songs (name TEXT)")
        let before = try Data(contentsOf: folder.database)

        await #expect(throws: LibraryRefusal.notALibrary) { try await library.read() }

        #expect(try Data(contentsOf: folder.database) == before)
    }

    /// The same places as the server's: `src/syntone/settings.py`.
    @Test func theFolderIsTheOneThatIsSetOrTheOperators() {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let here = FileManager.default.currentDirectoryPath

        #expect(LibraryFile.folder([:]).path == "\(home)/Music/syntone")
        for (set, folder) in [
            "": "\(home)/Music/syntone", "/a b/c": "/a b/c", "~/c": "\(home)/c",
            "sample": "\(here)/sample",
        ] {
            #expect(LibraryFile.folder(["SYNTONE_FOLDER": set]).path == folder)
        }
    }

    @Test func theAudioOfATrackIsInTheFolderByItsId() async throws {
        try folder.addLibrary()
        let track = try #require(try await library.read().tracks.min { $0.id < $1.id })

        let audio = library.audio(of: track)

        #expect(audio == folder.url.appending(path: "library/20260301-090000-electronic.flac"))
    }

    @Test(arguments: PulseStrength.allCases)
    func theStrengthOfThePulseIsReadAndSaved(strength: PulseStrength) async throws {
        try folder.addLibrary()
        #expect(try await library.settings()?.pulse == .high)
        let selection = "SELECT favourites || category || (mood IS NULL) FROM player"
        let before = try folder.value(selection)

        try await library.save(pulse: strength)

        #expect(try folder.value("SELECT pulse FROM player") == strength.rawValue)
        #expect(try await library.settings()?.pulse == strength)
        #expect(try folder.value(selection) == before)
    }

    @Test func theCategoriesAndTheMoodsAreInTheirOrder() async throws {
        try folder.addLibrary()
        try folder.run("UPDATE categories SET position = 4 WHERE name = 'Electronic'")

        let library = try await library.read()

        #expect(
            library.categories == [
                .init(name: "Classical", hue: 25), .init(name: "Cinematic", hue: 285),
                .init(name: "Electronic", hue: 200),
            ])
        #expect(library.moods == ["Calm", "Steady", "Driving"])
    }

    @Test(
        arguments: [
            (.favourites, "1 - -"), (.everything, "0 - -"),
            (.tracks(category: "Classical"), "0 Classical -"),
            (.tracks(mood: "Calm"), "0 - Calm"),
            (.tracks(category: "Cinematic", mood: "Steady"), "0 Cinematic Steady"),
        ] as [(Selection, String)])
    func theSelectionIsReadAndSaved(selection: Selection, saved: String) async throws {
        try folder.addLibrary()
        #expect(try await library.settings()?.selection == .tracks(category: "Electronic"))

        try await library.save(selection: selection)

        let sql = "SELECT favourites||' '||ifnull(category,'-')||' '||ifnull(mood,'-') FROM player"
        #expect(try folder.value(sql) == saved)
        #expect(try await library.settings() == .init(selection: selection, pulse: .high))
    }

    @Test func withoutALibraryThereAreNoSettingsAndNoneAreSaved() async throws {
        #expect(try await library.settings() == nil)

        await #expect(throws: LibraryRefusal.self) { try await library.save(pulse: .low) }
        await #expect(throws: LibraryRefusal.self) {
            try await library.save(selection: .everything)
        }

        #expect(try folder.names() == [])
    }

    /// Also when the server upgrades the file while the app has it open.
    @Test func nothingIsWrittenToAnotherVersion() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        try folder.run("UPDATE meta SET schema_version = 4; PRAGMA wal_checkpoint(TRUNCATE)")
        let before = try Data(contentsOf: folder.database)

        await #expect(throws: LibraryRefusal.otherVersion(4)) {
            try await library.save(pulse: .low)
        }
        await #expect(throws: LibraryRefusal.otherVersion(4)) {
            try await library.save(selection: .favourites)
        }

        #expect(try Data(contentsOf: folder.database) == before)
        #expect(try folder.value("SELECT pulse || favourites FROM player") == "High0")
        try folder.run("BEGIN IMMEDIATE; COMMIT")  // it holds no lock
    }

    @Test func aWriteThatTheDatabaseRefusesIsToldAndTheNextOneIsSaved() async throws {
        try folder.addLibrary()
        try folder.run(
            """
            CREATE TRIGGER refuse BEFORE UPDATE ON player BEGIN SELECT raise(ABORT, 'no'); END
            """)

        await #expect(throws: LibraryRefusal.unwritable("no")) {
            try await library.save(pulse: .low)
        }

        try folder.run("DROP TRIGGER refuse")
        try await library.save(pulse: .low)
        #expect(try await library.settings()?.pulse == .low)
    }

    @Test func aWriteWaitsForTheOneOfTheOtherApp() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        let server = try folder.beginWriting("UPDATE player SET mood = 'Calm'")

        let saved = Task { [library] in try await library.save(pulse: .low) }
        // It is on its way then, as a rule. When it is not, there is less to wait for.
        try await Task.sleep(for: .milliseconds(200))
        try server.commit()
        try await saved.value

        #expect(try folder.value("SELECT pulse || mood FROM player") == "LowCalm")
    }
}
