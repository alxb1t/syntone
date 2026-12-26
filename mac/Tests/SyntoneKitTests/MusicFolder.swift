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

    /// Without a library, and empty.
    init() throws {
        url = FileManager.default.temporaryDirectory.appending(path: "syntone-\(UUID())")
        defaults = UserDefaults(suiteName: url.appending(path: "defaults").path)!
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    }

    /// Makes the library in it: the tables and rows of `sample/library.sql`.
    func addLibrary() throws {
        let repository = URL(filePath: #filePath).appending(path: "../../../..").standardized
        let sample = repository.appending(path: "sample/library.sql")
        try run("PRAGMA journal_mode = WAL")  // as the server does
        try run(String(contentsOf: sample, encoding: .utf8))
    }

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
