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

    /// The names of all that is in it.
    func names() throws -> [String] {
        try FileManager.default.subpathsOfDirectory(atPath: url.path).sorted()
    }
}
