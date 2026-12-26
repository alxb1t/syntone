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
    init() throws {
        url = FileManager.default.temporaryDirectory.appending(path: "syntone-\(UUID())")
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
        try run("DELETE FROM tracks; UPDATE player SET category = NULL, pulse = 'Off'")
        for (i, track) in tracks.enumerated() { try add(track, older: i) }
    }

    /// As the server does with one that it has made: the newest, but for so many minutes.
    func add(_ track: TestTrack, older minutes: Int = 0) throws {
        try track.sound.write(to: audio(of: track))
        try run(
            """
            INSERT INTO tracks VALUES ('\(track.id)', '\(track.name)', '\(track.category)',
                '\(track.mood)', NULL, '', 0, '', 120, 0,
                strftime('%Y-%m-%dT%H:%M:%SZ', '2026-03-01', '-\(minutes) minutes'),
                \(Double(track.sound.left.count) / 48_000), 48000, NULL, NULL, NULL, '[]', NULL);
            INSERT INTO verdicts (track, liked) VALUES ('\(track.id)', \(track.isLiked ? 1 : 0))
            """)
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

    func audio(of track: TestTrack) -> URL { url.appending(path: "library/\(track.id).flac") }

    deinit { try? FileManager.default.removeItem(at: url) }

    /// On a connection of its own, as the server's is.
    func run(_ sql: String) throws {
        var connection: OpaquePointer?
        defer { sqlite3_close(connection) }
        try #require(sqlite3_open(database.path, &connection) == SQLITE_OK)
        let result = sqlite3_exec(connection, sql, nil, nil, nil)
        try #require(result == SQLITE_OK, "\(String(cString: sqlite3_errmsg(connection)))")
    }

    /// A write as the server has it, which holds the lock until it is committed.
    func beginWriting(_ sql: String) throws -> OpenWrite {
        let write = try OpenWrite(database)
        try write.run("BEGIN IMMEDIATE; \(sql)")
        return write
    }

    final class OpenWrite {
        private var connection: OpaquePointer?

        fileprivate init(_ database: URL) throws {
            try #require(sqlite3_open(database.path, &connection) == SQLITE_OK)
        }

        deinit { sqlite3_close(connection) }

        fileprivate func run(_ sql: String) throws {
            try #require(sqlite3_exec(connection, sql, nil, nil, nil) == SQLITE_OK)
        }

        func commit() throws { try run("COMMIT") }
    }

    /// Knows whether anybody wrote to the database since it was asked last, or since it is there.
    func watch() throws -> Watch { try Watch(database) }

    final class Watch {
        private var connection: OpaquePointer?
        private var version = 0

        fileprivate init(_ database: URL) throws {
            try #require(sqlite3_open(database.path, &connection) == SQLITE_OK)
            _ = try sawAWrite()
        }

        deinit { sqlite3_close(connection) }

        func sawAWrite() throws -> Bool {
            var statement: OpaquePointer?
            defer { sqlite3_finalize(statement) }
            let sql = "PRAGMA data_version"
            try #require(sqlite3_prepare_v2(connection, sql, -1, &statement, nil) == SQLITE_OK)
            try #require(sqlite3_step(statement) == SQLITE_ROW)
            let before = version
            version = Int(sqlite3_column_int64(statement, 0))
            return version != before
        }
    }

    /// The one value that this asks for, as text, on a connection of its own too.
    func value(_ sql: String) throws -> String? {
        var connection: OpaquePointer?
        var statement: OpaquePointer?
        defer {
            sqlite3_finalize(statement)
            sqlite3_close(connection)
        }
        try #require(sqlite3_open(database.path, &connection) == SQLITE_OK)
        try #require(sqlite3_prepare_v2(connection, sql, -1, &statement, nil) == SQLITE_OK)
        try #require(sqlite3_step(statement) == SQLITE_ROW)
        return sqlite3_column_text(statement, 0).map { String(cString: $0) }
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
    let sound: Noise

    var id: String { "20260301-090000-\(name)" }
}
