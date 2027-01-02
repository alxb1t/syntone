import Foundation
import Testing

@testable import SyntoneKit

/// Each alone, of the two that are read at once.
extension LibraryFile {
    fileprivate func read() throws(LibraryRefusal) -> Library { try contents().library }
    fileprivate func selection() throws(LibraryRefusal) -> Selection? { try contents().selection }
}

/// What the app plays is what `docs/library.md` says.
@Suite struct LibraryTests {
    let folder: MusicFolder
    let library: LibraryFile

    init() throws {
        folder = try MusicFolder()
        library = LibraryFile(in: folder.url, patience: 60)  // the machine may be busy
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
        let beats = try await library.beats(of: named)
        #expect(beats.count == 20)
        #expect(beats.prefix(3) == [0.52, 1.1867, 1.8533])

        let liked = try #require(tracks.first { $0.id == "20260301-090100-electronic" })
        #expect(liked.name == "Faded Rainfall")
        #expect(liked.isLiked)

        let new = try #require(tracks.first { $0.id == "20260301-090600-cinematic" })
        #expect(!new.isLiked)  // nothing was said of it yet: it has no verdict
        #expect(try await library.beats(of: new).isEmpty)
    }

    /// A fault of a later server, or an edit by hand: the table only wants them to be there.
    @Test(arguments: ["no list", "[0.5, NaN]", "[0.5, \"one\"]", "{\"beats\": [0.5]}", "0.5"])
    func beatsThatAreNoListOfNumbersAreToldOfTheirTrackAndHideNoOther(beats: String) async throws {
        try folder.addLibrary()
        let bad = "20260301-090200-classical"
        try folder.run("UPDATE tracks SET beats = '\(beats)' WHERE id = '\(bad)'")

        let tracks = try await library.read().tracks

        #expect(tracks.count == 6)
        for track in tracks where track.id != bad { _ = try await library.beats(of: track) }
        let named = try #require(tracks.first { $0.id == bad })
        let refusal = await #expect(throws: LibraryRefusal.self) {
            try await library.beats(of: named)
        }
        #expect(refusal == .badBeats(of: "Rain on the roof"))
        #expect(try #require(refusal).message.contains("Rain on the roof"))
    }

    @Test func theBeatsOfALibraryThatCannotBeUsedAreNotRead() async throws {
        try folder.addLibrary()
        let track = try #require(try await library.read().tracks.first)

        try folder.run("UPDATE meta SET schema_version = 5")
        await #expect(throws: LibraryRefusal.otherVersion(5)) { try await library.beats(of: track) }

        try folder.removeLibrary()
        await #expect(throws: none) { try await library.beats(of: track) }
        #expect(try folder.names() == [])

        try Data("no database".utf8).write(to: folder.database)
        await #expect(throws: LibraryRefusal.notALibrary) { try await library.beats(of: track) }
    }

    @Test func aTrackThatTheServerHasDeletedHasNoBeats() async throws {
        try folder.addLibrary()
        let track = try #require(try await library.read().tracks.first)
        try folder.run("PRAGMA foreign_keys = ON; DELETE FROM tracks WHERE id = '\(track.id)'")

        await #expect(throws: LibraryRefusal.trackIsGone) { try await library.beats(of: track) }
    }

    @Test func aTrackIsNewUntilItIsJudgedAndNeverWhileItIsLiked() async throws {
        try folder.addLibrary()
        let new = ["20260301-090600-cinematic", "20260301-090500-cinematic"]
        #expect(try await library.read().tracks.filter(\.isNew).map(\.id) == new)

        // The prototype's rating made a like without a verdict of this app.
        try folder.run("INSERT INTO verdicts (track, liked) VALUES ('\(new[0])', 1)")
        try folder.run("INSERT INTO verdicts (track, heard) VALUES ('\(new[1])', 1)")
        let tracks = try await library.read().tracks
        #expect(tracks.filter(\.isNew).isEmpty)
        #expect(tracks.filter { !$0.isHeard }.map(\.id) == [new[0]])

        try folder.run("UPDATE verdicts SET liked = 0, heard = 0")
        #expect(try await library.read().tracks.count(where: \.isNew) == 6)
    }

    /// As `clock` in `web/src/session/words.ts`.
    @Test func theLengthOfATrackIsWrittenInMinutesAndWholeSeconds() {
        let written = [
            (300, "5:00"), (65.4, "1:05"), (59.99, "0:59"), (0, "0:00"), (3729, "1:02:09"),
        ]
        for (length, words) in written {
            let track = Track(
                id: "", name: "", category: "", mood: "", isLiked: false, length: length,
                loudness: nil)
            #expect(track.clock == words)
        }
    }

    @Test func silenceHasNoLoudness() async throws {
        try folder.addLibrary()
        try folder.run("UPDATE tracks SET loudness = NULL")

        let tracks = try await library.read().tracks

        #expect(tracks.allSatisfy { $0.loudness == nil })
    }

    /// What is told of a folder without a library, which is not an empty one.
    private var none: LibraryRefusal { .noLibrary(in: folder.url.path) }

    @Test func aFolderWithoutALibraryIsNamedAndNoneIsMade() async throws {
        let nowhere = folder.url.appending(path: "nowhere")

        await #expect(throws: none) { try await library.read() }
        await #expect(throws: LibraryRefusal.noLibrary(in: nowhere.path)) {
            try await LibraryFile(in: nowhere).read()
        }
        #expect(none.message == "There is no library in \(folder.url.path).")

        #expect(try folder.names() == [])
    }

    /// As a server leaves it that was ended before it wrote anything.
    @Test func anEmptyFileIsNoLibraryEither() async throws {
        try Data().write(to: folder.database)
        await #expect(throws: none) { try await library.read() }
        #expect(try Data(contentsOf: folder.database).isEmpty)

        try folder.addLibrary()
        #expect(try await library.hasChanged())
        #expect(try await library.read().tracks.count == 6)
    }

    @Test func aLibraryThatIsMadeLaterIsReadThen() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        let away = folder.url.appending(path: "away.db")
        try FileManager.default.moveItem(at: folder.database, to: away)
        await #expect(throws: none) { try await library.read() }

        try FileManager.default.moveItem(at: away, to: folder.database)

        #expect(try await library.hasChanged())  // though it is the very same
        #expect(try await library.read().tracks.count == 6)
    }

    @Test func whatTheOtherAppWroteIsInTheNextRead() async throws {
        try folder.addLibrary()
        #expect(try await library.read().tracks.count == 6)

        try folder.run("DELETE FROM tracks WHERE category = 'Cinematic'")

        #expect(try await library.read().tracks.count == 4)
    }

    // MARK: Whether to read it again

    @Test func whatAnotherConnectionWritesIsAChangeUntilItIsRead() async throws {
        try folder.addLibrary()
        #expect(try await library.hasChanged())
        _ = try await library.read()
        #expect(try await library.hasChanged() == false)

        try folder.run("UPDATE tracks SET mood = 'Calm'")

        #expect(try await library.hasChanged())
        #expect(try await library.hasChanged())
        _ = try await library.read()
        #expect(try await library.hasChanged() == false)
    }

    @Test func whatTheAppWritesItselfIsNoChangeAndHidesNoneOfTheOther() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        for write in Write.allCases { try await write.save(in: library) }
        #expect(try await library.hasChanged() == false)

        try folder.run("UPDATE tracks SET mood = 'Calm'")
        for write in Write.allCases { try await write.save(in: library) }

        #expect(try await library.hasChanged())
    }

    @Test func aFileThatComesOrGoesIsAChange() async throws {
        // It is looked for again and again.
        await #expect(throws: none) { try await library.read() }
        #expect(try await library.hasChanged())

        try folder.addLibrary()
        #expect(try await library.hasChanged())
        #expect(try await library.read().tracks.count == 6)

        try folder.removeLibrary()
        #expect(try await library.hasChanged())
        await #expect(throws: none) { try await library.read() }
        await #expect(throws: none) {
            try await library.save(liked: true, of: "20260301-090200-classical")
        }
        #expect(try folder.names() == [])
    }

    /// An open file goes on living when it is removed: what is written to it then is lost.
    @Test func whenAnotherFileTakesThePlaceTheAppGoesOnWithThatOne() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        try await library.save(pulses: ["Calm": .off])
        try folder.removeLibrary()
        try folder.addLibrary()
        try folder.run("UPDATE tracks SET mood = 'Driving'")

        #expect(try await library.hasChanged())
        _ = try await library.save(liked: true, of: "20260301-090200-classical")

        #expect(try verdict("20260301-090200-classical") == "1 1 own")
        #expect(try await library.read().tracks.allSatisfy { $0.mood == "Driving" })
        #expect(try folder.value("PRAGMA integrity_check") == "ok")
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "Low")
    }

    /// A file that was open then is dead, though the one that is back is the same by all that names it.
    @Test func aDiskThatWasAwayForAMomentIsReadAndWrittenAgain() async throws {
        let disk = try Disk(in: folder)
        try disk.folder.addLibrary()
        let library = LibraryFile(in: disk.folder.url, patience: 60)
        #expect(try await library.read().tracks.count == 6)

        try disk.detach()
        try disk.attach()
        try? await library.save(pulses: ["Calm": .high])  // that is when the app finds out

        #expect(try await library.hasChanged())
        #expect(try await library.read().tracks.count == 6)
        try await library.save(pulses: ["Calm": .low])
        #expect(try await library.read().pulses["Calm"] == .low)
        #expect(try await library.hasChanged() == false)
    }

    /// A disk image, which the Finder does not show, with a music folder. It is gone after the test.
    private final class Disk {
        let folder: MusicFolder
        private let image: URL
        private let place: URL

        init(in outside: MusicFolder) throws {
            image = outside.url.appending(path: "disk.dmg")
            place = outside.url.appending(path: "disk")
            try Self.hdiutil("create", "-size", "10m", "-fs", "HFS+", image.path)
            try Self.attach(image, at: place)
            folder = try MusicFolder(in: place)
        }

        deinit { try? detach() }

        func attach() throws { try Self.attach(image, at: place) }

        /// As when it is pulled out: whoever has a file open there is not asked.
        func detach() throws { try Self.hdiutil("detach", "-force", place.path) }

        private static func attach(_ image: URL, at place: URL) throws {
            try hdiutil("attach", "-nobrowse", "-noautoopen", "-mountpoint", place.path, image.path)
        }

        private static func hdiutil(_ arguments: String...) throws {
            let process = Process()
            process.executableURL = URL(filePath: "/usr/bin/hdiutil")
            process.arguments = arguments + ["-quiet"]
            try process.run()
            process.waitForItsEnd()
            try #require(process.terminationStatus == 0, "hdiutil \(arguments)")
        }
    }

    @Test func aLibraryThatCannotBeUsedIsLookedAtUntilItCan() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        try folder.run("UPDATE meta SET schema_version = 5")

        for _ in 1...2 {
            #expect(try await library.hasChanged())
            await #expect(throws: LibraryRefusal.otherVersion(5)) { try await library.read() }
        }

        try folder.run("UPDATE meta SET schema_version = 4")
        #expect(try await library.hasChanged())
        _ = try await library.read()
        #expect(try await library.hasChanged() == false)
    }

    @Test(arguments: [2, 5]) func anotherVersionIsToldAndNotRead(version: Int) async throws {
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

        try folder.run("UPDATE meta SET schema_version = 5; DROP TABLE verdicts")

        await #expect(throws: LibraryRefusal.otherVersion(5)) { try await library.read() }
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
    func thePulseOfEachMoodIsReadAndSaved(strength: PulseStrength) async throws {
        try folder.addLibrary()
        #expect(
            try await library.read().pulses == ["Calm": .low, "Steady": .high, "Driving": .high])

        try await library.save(pulses: ["Calm": strength, "Driving": .off])

        #expect(
            try await library.read().pulses == [
                "Calm": strength, "Steady": .high, "Driving": .off,
            ])
        let saved = "SELECT group_concat(name || ' ' || pulse) FROM moods WHERE name = 'Calm'"
        #expect(try folder.value(saved) == "Calm \(strength.rawValue)")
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
        #expect(try await library.selection() == .tracks(category: "Electronic"))

        try await library.save(selection: selection)

        let sql = "SELECT favourites||' '||ifnull(category,'-')||' '||ifnull(mood,'-') FROM player"
        #expect(try folder.value(sql) == saved)
        #expect(try await library.selection() == selection)
    }

    @Test func withoutALibraryThereAreNoSettingsAndNoneAreSaved() async throws {
        await #expect(throws: none) { try await library.selection() }

        await #expect(throws: none) {
            try await library.save(pulses: ["Calm": .low])
        }
        await #expect(throws: none) {
            try await library.save(selection: .everything)
        }
        await #expect(throws: none) { try await library.save(liked: true, of: "a") }
        await #expect(throws: none) { try await library.saveNotForMe("a") }

        #expect(try folder.names() == [])
    }

    // MARK: What the listener says of a track

    /// The verdict on this track, and `own` for its own name.
    private func verdict(_ id: String) throws -> String? {
        try folder.value(
            """
            SELECT max(liked || ' ' || heard || iif(not_for_me_at IS NULL, '', ' away')
                || iif(own_name IS NULL, '', ' own')) FROM verdicts WHERE track = '\(id)'
            """)
    }

    @Test(arguments: [
        ("20260301-090600-cinematic", nil, "1 1", "0 1"),
        ("20260301-090200-classical", "0 1 own", "1 1 own", "0 1 own"),
    ])
    func aLikeIsSavedAndTakenBack(
        id: String, before: String?, liked: String, takenBack: String
    ) async throws {
        try folder.addLibrary()
        #expect(try verdict(id) == before)

        #expect(try await library.save(liked: true, of: id))
        #expect(try verdict(id) == liked)
        #expect(try await library.read().tracks.first { $0.id == id }?.isLiked == true)

        #expect(try await library.save(liked: false, of: id))
        #expect(try verdict(id) == takenBack)
    }

    @Test func notForMeIsSavedWithItsTimeAndLeavesTheLikeAndTheName() async throws {
        try folder.addLibrary()
        try folder.run("UPDATE verdicts SET own_name = 'Rain' WHERE liked")

        try await library.saveNotForMe("20260301-090100-electronic")
        try await library.saveNotForMe("20260301-090600-cinematic")

        #expect(try verdict("20260301-090100-electronic") == "1 1 away own")
        #expect(try verdict("20260301-090600-cinematic") == "0 1 away")
        let age = """
            SELECT max(unixepoch() - unixepoch(not_for_me_at)) FROM verdicts
            WHERE track <> '20260301-090300-classical'
            """
        #expect((0...60).contains(Int(try #require(try folder.value(age))) ?? -1))
        #expect(try await library.read().tracks.count == 4)
    }

    @Test func aTrackThatTheServerHasDeletedIsToldAndGetsNoVerdict() async throws {
        try folder.addLibrary()
        let id = "20260301-090100-electronic"
        try folder.run("PRAGMA foreign_keys = ON; DELETE FROM tracks WHERE id = '\(id)'")

        await #expect(throws: LibraryRefusal.trackIsGone) {
            try await library.save(liked: true, of: id)
        }
        await #expect(throws: LibraryRefusal.trackIsGone) { try await library.saveNotForMe(id) }
        #expect(try await library.save(liked: false, of: id) == false)

        #expect(try verdict(id) == nil)
    }

    /// The page that both apps are written from gives the statements.
    @Test(arguments: [
        ("Like", Statement.like), ("Take the like back", Statement.takeLikeBack),
        ("Not for me", Statement.notForMe), ("The selection", Statement.selection),
        ("The pulse of a mood", Statement.pulse), ("The beats of one track", Statement.beats),
    ])
    func eachStatementIsTheOneOfTheLibrarysPage(title: String, statement: String) throws {
        let page = try String(
            contentsOf: MusicFolder.repository.appending(path: "docs/library.md"), encoding: .utf8)
        let from = try #require(page.range(of: "\n\(title):\n\n```sql\n")).upperBound
        let to = try #require(page.range(of: "```", range: from..<page.endIndex)).lowerBound

        #expect(words(statement) == words(String(page[from..<to])))
    }

    private func words(_ sql: String) -> [Substring] { sql.split(whereSeparator: \.isWhitespace) }

    /// Each write there is.
    enum Write: CaseIterable {
        case like, takeLikeBack, notForMe, selection, pulse

        func save(in library: LibraryFile) async throws {
            switch self {
            case .like: _ = try await library.save(liked: true, of: "20260301-090200-classical")
            case .takeLikeBack:
                _ = try await library.save(liked: false, of: "20260301-090100-electronic")
            case .notForMe: try await library.saveNotForMe("20260301-090200-classical")
            case .selection: try await library.save(selection: .favourites)
            case .pulse: try await library.save(pulses: ["Calm": .off])
            }
        }
    }

    /// Also when the server upgrades the file while the app has it open.
    @Test(arguments: Write.allCases, [2, 5])
    func nothingIsWrittenToAnotherVersion(write: Write, version: Int) async throws {
        try folder.addLibrary()
        _ = try await library.read()
        try folder.run(
            "UPDATE meta SET schema_version = \(version); PRAGMA wal_checkpoint(TRUNCATE)")
        let before = try Data(contentsOf: folder.database)
        let other = try folder.watch()

        await #expect(throws: LibraryRefusal.otherVersion(version)) {
            try await write.save(in: library)
        }

        #expect(try !other.sawAWrite())
        #expect(try Data(contentsOf: folder.database) == before)
        try folder.run("BEGIN IMMEDIATE; COMMIT")  // it holds no lock

        // The version is right again, and so is the write.
        try folder.run("UPDATE meta SET schema_version = 4")
        #expect(try other.sawAWrite())
        try await write.save(in: library)
        #expect(try other.sawAWrite())
    }

    /// The upgrade is under way when the app wants to write, so that it waits for it.
    @Test(arguments: Write.allCases)
    func nothingIsWrittenWhenTheVersionChangesBeforeTheWriteHasItsTurn(write: Write) async throws {
        try folder.addLibrary()
        _ = try await library.read()
        let other = try folder.watch()
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")

        let saving = Task { [library] in try await write.save(in: library) }
        // It is on its way then, as a rule. When it is not, there is less to wait for.
        try await Task.sleep(for: .milliseconds(100))
        try server.commit()
        #expect(try other.sawAWrite())  // that of the server
        await #expect(throws: LibraryRefusal.otherVersion(5)) { try await saving.value }

        #expect(try !other.sawAWrite())
    }

    @Test func aWriteThatTheDatabaseRefusesIsToldAndTheNextOneIsSaved() async throws {
        try folder.addLibrary()
        try folder.run(
            """
            CREATE TRIGGER refuse BEFORE UPDATE ON moods BEGIN SELECT raise(ABORT, 'no'); END
            """)

        await #expect(throws: LibraryRefusal.unwritable("no")) {
            try await library.save(pulses: ["Calm": .low])
        }

        try folder.run("DROP TRIGGER refuse")
        try await library.save(pulses: ["Calm": .low])
        #expect(try await library.read().pulses["Calm"] == .low)
    }

    /// More of them than the Mac has cores: each library waits on a thread of its own, not on one of those
    /// that all the rest of the app shares.
    @Test func writesThatWaitForTheOtherAppHoldUpNothingElse() async throws {
        var waiting: [(MusicFolder, MusicFolder.Connection, Task<Void, any Error>)] = []
        for _ in 0..<2 * ProcessInfo.processInfo.activeProcessorCount {
            let folder = try MusicFolder()
            try folder.addLibrary()
            let server = try folder.beginWriting("UPDATE player SET mood = 'Calm'")
            let library = LibraryFile(in: folder.url, patience: 60)
            let saved = Task { try await library.save(pulses: ["Calm": .off]) }
            waiting.append((folder, server, saved))
        }

        // They are on their way then, as a rule. When they are not, there is less to wait for.
        try await Task.sleep(for: .milliseconds(200))

        for (_, server, saved) in waiting {
            try server.commit()
            try await saved.value
        }
    }

    @Test func aWriteWaitsForTheOneOfTheOtherApp() async throws {
        try folder.addLibrary()
        _ = try await library.read()
        let server = try folder.beginWriting("UPDATE player SET mood = 'Calm'")

        let saved = Task { [library] in try await library.save(pulses: ["Calm": .off]) }
        // It is on its way then, as a rule. When it is not, there is less to wait for.
        try await Task.sleep(for: .milliseconds(200))
        try server.commit()
        try await saved.value

        #expect(
            try folder.value("SELECT pulse || mood FROM moods JOIN player ON mood = name")
                == "OffCalm")
    }
}
