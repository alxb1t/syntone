import Foundation
import SQLite3

/// The library in the music folder, which the server may use at the same time: `docs/library.md`.
/// An actor, for a read can wait for the disk.
public actor LibraryFile {
    /// The schema version that this app was written for.
    static let version = 4

    private let folder: URL
    private let patience: Int
    /// A thread of its own. A write waits for the other app, for seconds, and on a thread that all
    /// share it would hold up whatever else is to run there.
    private let queue = DispatchSerialQueue(label: "syntone.library")
    public nonisolated var unownedExecutor: UnownedSerialExecutor {
        queue.asUnownedSerialExecutor()
    }
    /// Nil until there is a file.
    private var database: Database?
    /// Tells whether there was a write by another connection between two of them.
    private struct Moment: Equatable {
        /// Nil when there is no file.
        let place: Database.Place?
        let version: Int?
    }
    /// That of the last time that all was read.
    private var seen: Moment?

    public init(in folder: URL) { self.init(in: folder, patience: 5) }

    /// `patience` is how long a write waits for the one of the other app, in seconds.
    package init(in folder: URL, patience: Int) {
        self.folder = folder
        self.patience = patience
    }

    /// The music folder that `SYNTONE_FOLDER` names in this environment, or else the operator's.
    public static func folder(_ environment: [String: String]) -> URL {
        let set = environment["SYNTONE_FOLDER"] ?? ""
        let path = set.isEmpty ? "~/Music/syntone" : set
        return URL(filePath: NSString(string: path).expandingTildeInPath)
    }

    /// The tracks to play and what sorts them, and the last selection, of either app, at the same
    /// moment.
    func contents() throws(LibraryRefusal) -> (library: Library, selection: Selection?) {
        // Before it: what is written meanwhile counts as a change, whether it is read or not.
        let moment = try moment()
        let contents = try reading { database in
            let moods = try database.rows("SELECT name, pulse FROM moods ORDER BY position") {
                (name: $0.text(0), pulse: PulseStrength(rawValue: $0.text(1)) ?? .medium)
            }
            let library = Library(
                categories: try database.rows("SELECT name, hue FROM categories ORDER BY position")
                {
                    .init(name: $0.text(0), hue: $0.integer(1))
                },
                moods: moods.map(\.name),
                pulses: Dictionary(uniqueKeysWithValues: moods.map { ($0.name, $0.pulse) }),
                tracks: try Self.tracks(in: database),
                notForMe: Set(
                    try database.rows(
                        "SELECT track FROM verdicts WHERE not_for_me_at IS NOT NULL"
                    ) { $0.text(0) }))
            return (library: library, selection: try Self.selection(in: database))
        }
        // What comes later is read, whatever there was before.
        seen = contents == nil ? nil : moment
        guard let contents else { throw .noLibrary(in: folder.path) }
        return contents
    }

    /// Whether anybody else has written since all was read last, or a file has come or gone. Cheap
    /// enough to ask every other second.
    func hasChanged() throws(LibraryRefusal) -> Bool { try moment() != seen }

    private func moment() throws(LibraryRefusal) -> Moment {
        try refusing(LibraryRefusal.unreadable) {
            let database = try opened()
            return Moment(place: database?.place, version: try database?.version())
        }
    }

    /// Every beat of this track, in seconds from the start of the audio. They are read when the track is
    /// to play, and not with the list: a write of the other app costs no read of them, and beats that are
    /// no list of numbers leave out this one track.
    ///
    /// On a connection of its own, and away from the caller: a save may wait for the other app, and the
    /// music does not wait with it.
    @concurrent nonisolated func beats(
        of track: Track
    ) async throws(LibraryRefusal) -> [Double] {
        var found: String?
        do {
            if let database = try Database(at: file, patience: patience) {
                found = try database.reading {
                    try Self.checkVersion(of: database)
                    let values: [String: Database.Parameter] = [":track": .text(track.id)]
                    return try database.rows(Statement.beats, values) { $0.text(0) }.first
                }
            }
        } catch {
            throw Self.refusal(for: error, LibraryRefusal.unreadable)
        }
        if let missing { throw missing }
        guard let found else { throw .trackIsGone }
        guard let beats = try? JSONDecoder().decode([Double].self, from: Data(found.utf8)) else {
            throw .badBeats(of: track.name)
        }
        return beats
    }

    /// Of each of these moods, or of none.
    func save(pulses: [String: PulseStrength]) throws(LibraryRefusal) {
        try writing { database in
            for (mood, pulse) in pulses {
                try database.run(
                    Statement.pulse, [":mood": .text(mood), ":pulse": .text(pulse.rawValue)])
            }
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
            try database.run(Statement.selection, values)
        }
    }

    /// False when nothing is known of the track that could be taken back: the server may have deleted
    /// it.
    func save(liked: Bool, of track: String) throws(LibraryRefusal) -> Bool {
        try judge(track, liked ? Statement.like : Statement.takeLikeBack) > 0
    }

    func saveNotForMe(_ track: String) throws(LibraryRefusal) {
        _ = try judge(track, Statement.notForMe)
    }

    /// Gives how many verdicts it changed, or made.
    private func judge(_ track: String, _ statement: String) throws(LibraryRefusal) -> Int {
        try writing { database in
            do throws(Database.Failure) {
                try database.run(statement, [":track": .text(track)])
            } catch  where error.code == Database.foreignKey {
                throw LibraryRefusal.trackIsGone
            }
            return database.changes
        }
    }

    public nonisolated func audio(of track: Track) -> URL {
        folder.appending(path: "library/\(track.id).flac")
    }

    /// Nil when there is no library.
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
    private func writing<Value>(
        _ body: (Database) throws -> Value
    ) throws(LibraryRefusal) -> Value {
        try refusing(LibraryRefusal.unwritable) {
            guard let database = try opened() else {
                throw LibraryRefusal.noLibrary(in: folder.path)
            }
            return try database.writing {
                // Again each time: the server may have upgraded the file since.
                try Self.checkVersion(of: database)
                return try body(database)
            }
        }
    }

    private nonisolated var file: URL { folder.appending(path: "syntone.db") }

    /// Told when the folder has no library now. Nobody waits for it: no database is opened.
    nonisolated var missing: LibraryRefusal? {
        Database.isMissing(file) ? .noLibrary(in: folder.path) : nil
    }

    /// Nil when there is no file. The one that is there now: an open file goes on living when it is
    /// removed or another takes its place, and what is written to it then is lost.
    private func opened() throws -> Database? {
        if let database, database.place == Database.Place(of: file), missing == nil {
            return database
        }
        database = nil
        database = try Database(at: file, patience: patience)
        return database
    }

    /// What `body` gives, or why it could not, as a refusal.
    private func refusing<Value>(
        _ refusal: (String) -> LibraryRefusal, _ body: () throws -> Value
    ) throws(LibraryRefusal) -> Value {
        do {
            return try body()
        } catch {
            if let failure = error as? Database.Failure, failure.code & 0xFF == SQLITE_IOERR {
                // Its disk was away, perhaps, and an open file does not come back with it. The next one
                // to ask opens the file anew, and reads all: another connection counts by itself.
                (database, seen) = (nil, nil)
            }
            throw Self.refusal(for: error, refusal)
        }
    }

    /// What went wrong, in the words of the library. `refusal` takes what the system says about it.
    private static func refusal(
        for error: any Error, _ refusal: (String) -> LibraryRefusal
    ) -> LibraryRefusal {
        switch error {
        case let refusal as LibraryRefusal: refusal
        case let failure as Database.Failure:
            failure.code == SQLITE_NOTADB ? .notALibrary : refusal(failure.message)
        default: refusal(error.localizedDescription)
        }
    }

    private static func checkVersion(of database: Database) throws {
        guard let version = try schemaVersion(of: database) else {
            throw LibraryRefusal.notALibrary
        }
        guard version == Self.version else { throw LibraryRefusal.otherVersion(version) }
    }

    /// Nil when the file has none, and so is no library.
    private static func schemaVersion(of database: Database) throws(Database.Failure) -> Int? {
        let tables = try database.rows(
            "SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name = 'meta'"
        ) { $0.integer(0) }
        guard tables == [1] else { return nil }
        return try database.rows("SELECT schema_version FROM meta") { $0.integer(0) }.first
    }

    private static func selection(in database: Database) throws(Database.Failure) -> Selection? {
        try database.rows("SELECT favourites, category, mood FROM player") { row in
            row.integer(0) == 1
                ? .favourites : .tracks(category: row.textOrNil(1), mood: row.textOrNil(2))
        }.first
    }

    private static func tracks(in database: Database) throws(Database.Failure) -> [Track] {
        try database.rows(
            """
            SELECT id, coalesce(own_name, name), category, mood, coalesce(liked, 0),
                   coalesce(heard, 0), length, loudness
            FROM tracks LEFT JOIN verdicts ON verdicts.track = tracks.id
            WHERE not_for_me_at IS NULL AND length IS NOT NULL
            ORDER BY made_at DESC, id DESC
            """
        ) { row in
            Track(
                id: row.text(0), name: row.text(1), category: row.text(2), mood: row.text(3),
                isLiked: row.integer(4) == 1, isHeard: row.integer(5) == 1, length: row.real(6),
                loudness: row.realOrNil(7))
        }
    }
}
