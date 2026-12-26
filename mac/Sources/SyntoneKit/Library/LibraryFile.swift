import Foundation
import SQLite3

/// The library in the music folder, which the server may use at the same time: `docs/library.md`.
/// An actor, for a read can wait for the disk.
public actor LibraryFile {
    /// The schema version that this app was written for.
    static let version = 3

    private let folder: URL
    /// Nil until there is a file.
    private var database: Database?

    public init(in folder: URL) {
        self.folder = folder
    }

    /// The music folder that `SYNTONE_FOLDER` names in this environment, or else the operator's.
    public static func folder(_ environment: [String: String]) -> URL {
        let set = environment["SYNTONE_FOLDER"] ?? ""
        let path = set.isEmpty ? "~/Music/syntone" : set
        return URL(filePath: NSString(string: path).expandingTildeInPath)
    }

    /// The tracks to play, and what sorts them. An empty one when there is none yet.
    public func read() throws(LibraryRefusal) -> Library {
        try reading { database in
            Library(
                categories: try database.rows("SELECT name, hue FROM categories ORDER BY position")
                {
                    .init(name: $0.text(0), hue: $0.integer(1))
                },
                moods: try database.rows("SELECT name FROM moods ORDER BY position") { $0.text(0) },
                tracks: try Self.tracks(in: database))
        } ?? .empty
    }

    /// What was set last, in either app.
    struct Settings: Equatable {
        var selection: Selection
        var pulse: PulseStrength
    }

    /// Nil when there is no library yet.
    func settings() throws(LibraryRefusal) -> Settings? {
        try reading { database in
            try database.rows("SELECT favourites, category, mood, pulse FROM player") { row in
                Settings(
                    selection: row.integer(0) == 1
                        ? .favourites
                        : .tracks(category: row.textOrNil(1), mood: row.textOrNil(2)),
                    pulse: PulseStrength(rawValue: row.text(3)) ?? .medium)
            }.first
        } ?? nil
    }

    func save(pulse: PulseStrength) throws(LibraryRefusal) {
        try writing { database in
            try database.run("UPDATE player SET pulse = :pulse", [":pulse": .text(pulse.rawValue)])
        }
    }

    func save(selection: Selection) throws(LibraryRefusal) {
        var (category, mood): (String?, String?)
        if case .tracks(let ofCategory, let ofMood) = selection {
            (category, mood) = (ofCategory, ofMood)
        }
        let values: [String: Database.Parameter] = [
            ":favourites": .integer(selection == .favourites ? 1 : 0),
            ":category": .text(orNull: category), ":mood": .text(orNull: mood),
        ]
        try writing { database in
            try database.run(
                "UPDATE player SET favourites = :favourites, category = :category, mood = :mood",
                values)
        }
    }

    public nonisolated func audio(of track: Track) -> URL {
        folder.appending(path: "library/\(track.id).flac")
    }

    /// Nil when there is no library yet.
    private func reading<Value>(_ body: (Database) throws -> Value) throws(LibraryRefusal) -> Value?
    {
        try refusing(LibraryRefusal.unreadable) {
            guard let database = try opened() else { return nil }
            return try database.reading {
                try Self.checkVersion(of: database)
                return try body(database)
            }
        }
    }

    /// `body` holds nothing but its statements: the other app may wait for them.
    private func writing(_ body: (Database) throws -> Void) throws(LibraryRefusal) {
        try refusing(LibraryRefusal.unwritable) {
            guard let database = try opened() else {
                throw LibraryRefusal.unwritable("there is none yet")
            }
            try database.writing {
                // Again each time: the server may have upgraded the file since.
                try Self.checkVersion(of: database)
                try body(database)
            }
        }
    }

    /// Nil when there is no file.
    private func opened() throws -> Database? {
        if database == nil { database = try Database(at: folder.appending(path: "syntone.db")) }
        return database
    }

    /// What went wrong, in the words of the library. `refusal` takes what the system says about it.
    private func refusing<Value>(
        _ refusal: (String) -> LibraryRefusal, _ body: () throws -> Value
    ) throws(LibraryRefusal) -> Value {
        do {
            return try body()
        } catch let refusal as LibraryRefusal {
            throw refusal
        } catch let failure as Database.Failure {
            throw failure.code == SQLITE_NOTADB ? .notALibrary : refusal(failure.message)
        } catch {
            throw refusal(error.localizedDescription)
        }
    }

    private static func checkVersion(of database: Database) throws {
        guard let version = try version(of: database) else { throw LibraryRefusal.notALibrary }
        guard version == Self.version else { throw LibraryRefusal.otherVersion(version) }
    }

    /// Nil when the file has none, and so is no library.
    private static func version(of database: Database) throws(Database.Failure) -> Int? {
        let tables = try database.rows(
            "SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name = 'meta'"
        ) { $0.integer(0) }
        guard tables == [1] else { return nil }
        return try database.rows("SELECT schema_version FROM meta") { $0.integer(0) }.first
    }

    private static func tracks(in database: Database) throws(Database.Failure) -> [Track] {
        try database.rows(
            """
            SELECT id, coalesce(own_name, name), category, mood, coalesce(liked, 0),
                   length, loudness, tempo, beats
            FROM tracks LEFT JOIN verdicts ON verdicts.track = tracks.id
            WHERE not_for_me_at IS NULL AND length IS NOT NULL
            ORDER BY made_at DESC, id DESC
            """
        ) { row throws(Database.Failure) in
            let id = row.text(0)
            guard let beats = try? JSONDecoder().decode([Double].self, from: Data(row.text(8).utf8))
            else { throw .init(code: SQLITE_MISMATCH, message: "the beats of \(id) are no list") }
            return Track(
                id: id, name: row.text(1), category: row.text(2), mood: row.text(3),
                isLiked: row.integer(4) == 1, length: row.real(5), loudness: row.realOrNil(6),
                tempo: row.realOrNil(7), beats: beats)
        }
    }
}
