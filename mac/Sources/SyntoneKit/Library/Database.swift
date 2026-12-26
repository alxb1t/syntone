import Foundation
import SQLite3

/// A connection to the SQLite file that both apps use, opened as `docs/library.md` says.
final class Database {
    struct Failure: Error {
        let code: Int32
        let message: String
    }

    private let connection: OpaquePointer

    /// Nil when there is no file. None is made.
    init?(at file: URL) throws(Failure) {
        var connection: OpaquePointer?
        let opened = sqlite3_open_v2(file.path, &connection, SQLITE_OPEN_READWRITE, nil)
        guard opened == SQLITE_OK, let connection else {
            sqlite3_close(connection)
            // SQLite has one error for a file that is not there and one that may not be opened.
            var status = stat()
            if stat(file.path, &status) != 0, [ENOENT, ENOTDIR].contains(errno) { return nil }
            throw Failure(code: opened, message: String(cString: sqlite3_errstr(opened)))
        }
        self.connection = connection
        try run("PRAGMA foreign_keys = ON")
        try run("PRAGMA busy_timeout = 5000")
    }

    deinit { sqlite3_close(connection) }

    func run(_ sql: String) throws(Failure) {
        _ = try rows(sql) { _ in }
    }

    /// What `read` makes of each row.
    func rows<Value>(
        _ sql: String, read: (Row) throws(Failure) -> Value
    ) throws(Failure) -> [Value] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(connection, sql, -1, &statement, nil) == SQLITE_OK, let statement
        else { throw failure() }
        defer { sqlite3_finalize(statement) }
        var values: [Value] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW: values.append(try read(Row(statement: statement)))
            case SQLITE_DONE: return values
            default: throw failure()
            }
        }
    }

    /// All that `body` reads is of the same moment, also when the other app writes meanwhile.
    func reading<Value>(_ body: () throws(Failure) -> Value) throws(Failure) -> Value {
        try run("BEGIN")
        defer { try? run("ROLLBACK") }  // nothing was written
        return try body()
    }

    private func failure() -> Failure {
        Failure(
            code: sqlite3_errcode(connection), message: String(cString: sqlite3_errmsg(connection)))
    }

    /// The row that a statement is at. The columns count from 0.
    struct Row {
        fileprivate let statement: OpaquePointer

        func integer(_ column: Int32) -> Int { Int(sqlite3_column_int64(statement, column)) }

        func text(_ column: Int32) -> String {
            sqlite3_column_text(statement, column).map { String(cString: $0) } ?? ""
        }

        func real(_ column: Int32) -> Double { sqlite3_column_double(statement, column) }

        func realOrNil(_ column: Int32) -> Double? {
            sqlite3_column_type(statement, column) == SQLITE_NULL ? nil : real(column)
        }
    }
}
