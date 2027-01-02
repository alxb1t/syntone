import Foundation
import SQLite3
import Testing

/// A music folder for one test, gone after it. Never the operator's. A suite holds it, for Swift lets
/// go of a local one at its last use, before the test is over.
final class MusicFolder {
    let url: URL
    var database: URL { url.appending(path: "syntone.db") }

    /// What the Mac app keeps for itself, in this folder too. Named by a path, they are not among those
    /// of the operator.
    let defaults: UserDefaults

    static let repository = URL(filePath: #filePath).appending(path: "../../../..").standardized

    /// Without a library, and empty.
    init(in parent: URL = FileManager.default.temporaryDirectory) throws {
        url = parent.appending(path: "syntone-\(UUID())")
        defaults = UserDefaults(suiteName: url.appending(path: "defaults").path)!
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    }

    /// Makes the library in it: the tables and rows of `sample/library.sql`.
    func addLibrary() throws {
        let sample = Self.repository.appending(path: "sample/library.sql")
        try run("PRAGMA journal_mode = WAL")  // as the server does
        try run(String(contentsOf: sample, encoding: .utf8))
    }

    /// Makes a library of these tracks alone, the newest first, with Everything selected. Neither a
    /// pulse nor a loudness changes what is heard of them.
    func addLibrary(of tracks: [TestTrack]) throws {
        try addLibrary()
        try run(
            "DELETE FROM tracks; UPDATE player SET category = NULL; UPDATE moods SET pulse = 'Off'")
        for (i, track) in tracks.enumerated() { try add(track, older: i) }
    }

    /// As the server does with one that it has made: the newest, but for so many minutes.
    func add(_ track: TestTrack, older minutes: Int = 0) throws {
        try track.sound.write(to: audio(of: track))
        for (table, name, rest) in [
            ("categories", track.category, "0, 10"), ("moods", track.mood, "10, 'Off'"),
        ] { try run("INSERT OR IGNORE INTO \(table) VALUES ('\(name)', \(rest))") }
        try run(
            """
            PRAGMA ignore_check_constraints = \(track.ownID == nil ? "OFF" : "ON");
            INSERT INTO tracks VALUES ('\(track.id)', '\(track.name)', '\(track.category)',
                '\(track.mood)', NULL, '', 0, '', 120, 0,
                strftime('%Y-%m-%dT%H:%M:%SZ', '2026-03-01', '-\(minutes) minutes'),
                \(Double(track.sound.left.count) / 48_000), 48000, NULL, NULL, NULL,
                '\(track.beats)', NULL);
            INSERT INTO verdicts (track, liked, heard)
            VALUES ('\(track.id)', \(track.isLiked ? 1 : 0), \(track.isHeard ? 1 : 0))
            """)
    }

    /// These alone, in this order.
    func setKinds(categories: [String], moods: [String]) throws {
        try run("DELETE FROM categories; DELETE FROM moods")
        for (i, name) in categories.enumerated() {
            try run("INSERT INTO categories VALUES ('\(name)', \(45 * i), \(i))")
        }
        for (i, name) in moods.enumerated() {
            try run("INSERT INTO moods VALUES ('\(name)', \(i), 'Off')")
        }
    }

    func removeLibrary() throws {
        for name in try names() where name.hasPrefix("syntone.db") {
            try FileManager.default.removeItem(at: url.appending(path: name))
        }
    }

    /// As the server deletes one: its row, what was said of it, and its audio.
    func delete(_ track: TestTrack) throws {
        try run("PRAGMA foreign_keys = ON; DELETE FROM tracks WHERE id = '\(track.id)'")
        try FileManager.default.removeItem(at: audio(of: track))
    }

    private var away: URL { url.appendingPathExtension("away") }

    /// The whole folder, with all that is in it, has another name until `comeBack`.
    func goAway() throws { try FileManager.default.moveItem(at: url, to: away) }

    func comeBack() throws { try FileManager.default.moveItem(at: away, to: url) }

    /// Nothing in the folder can be opened, though it is there, until it is readable again.
    func setReadable(_ isReadable: Bool) throws {
        try FileManager.default.setAttributes(
            [.posixPermissions: isReadable ? 0o755 : 0], ofItemAtPath: url.path)
    }

    func audio(of track: TestTrack) -> URL { url.appending(path: "library/\(track.id).flac") }

    deinit {
        try? setReadable(true)
        for folder in [url, away] { try? FileManager.default.removeItem(at: folder) }
    }

    /// On a connection of its own, as the server's is.
    func run(_ sql: String) throws { try Connection(database).run(sql) }

    /// The one value that this asks for, as text, on a connection of its own too.
    func value(_ sql: String) throws -> String? { try Connection(database).value(sql) }

    /// A write as the server has it, which holds the lock until it is committed. A player that wants to save
    /// waits for it on the thread of its library, and holds up no other test.
    func beginWriting(_ sql: String) throws -> Connection {
        let connection = try Connection(database)
        try connection.run("BEGIN IMMEDIATE; \(sql)")
        return connection
    }

    final class Connection {
        private var connection: OpaquePointer?

        fileprivate init(_ database: URL) throws {
            try #require(sqlite3_open(database.path, &connection) == SQLITE_OK)
        }

        deinit { sqlite3_close(connection) }

        fileprivate func run(_ sql: String) throws {
            let result = sqlite3_exec(connection, sql, nil, nil, nil)
            try #require(result == SQLITE_OK, "\(String(cString: sqlite3_errmsg(connection)))")
        }

        fileprivate func value(_ sql: String) throws -> String? {
            var statement: OpaquePointer?
            defer { sqlite3_finalize(statement) }
            try #require(sqlite3_prepare_v2(connection, sql, -1, &statement, nil) == SQLITE_OK)
            try #require(sqlite3_step(statement) == SQLITE_ROW)
            return sqlite3_column_text(statement, 0).map { String(cString: $0) }
        }

        func commit() throws { try run("COMMIT") }
    }

    /// Knows whether anybody wrote to the database since it was asked last, or since it is there.
    func watch() throws -> Watch { try Watch(Connection(database)) }

    final class Watch {
        private let connection: Connection
        private var version: String?

        fileprivate init(_ connection: Connection) throws {
            self.connection = connection
            _ = try sawAWrite()
        }

        func sawAWrite() throws -> Bool {
            let before = version
            version = try connection.value("PRAGMA data_version")
            return version != before
        }
    }

    /// The names of all that is in it.
    func names() throws -> [String] {
        try FileManager.default.subpathsOfDirectory(atPath: url.path).sorted()
    }
}

/// A track of a library that a test makes.
struct TestTrack {
    let name: String
    var category = "Electronic"
    var mood = "Calm"
    var isLiked = false
    /// Judged once. Until then, and without a like, it is NEW.
    var isHeard = false
    let sound: Noise
    /// As the library has them: a JSON list of numbers, unless a test wants a fault there.
    var beats = "[]"
    /// One that the server would not give it.
    var ownID: String?

    var id: String {
        ownID ?? "20260301-090000-" + name.lowercased().replacing(/[^a-z0-9]+/, with: "-")
    }
}
