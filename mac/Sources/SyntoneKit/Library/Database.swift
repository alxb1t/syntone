import Foundation
import SQLite3

/// A connection to the SQLite file that both apps use, opened as `docs/library.md` says.
final class Database {
    struct Failure: Error {
        /// The extended one of SQLite, which tells more.
        let code: Int32
        let message: String
    }

    /// The code of a write that names what is not there. In C it is a macro,
    /// `SQLITE_CONSTRAINT_FOREIGNKEY`.
    static let foreignKey = SQLITE_CONSTRAINT | 3 << 8

    /// What a parameter of a statement can be.
    enum Parameter {
        case text(String)
        case integer(Int)
        case null

        /// Nil is `NULL`.
        static func text(orNull text: String?) -> Parameter { text.map(Parameter.text) ?? .null }
    }

    /// Tells a file from another that has the same path at another time.
    struct Place: Equatable {
        private let device: dev_t
        private let number: ino_t

        /// Nil when there is no file.
        init?(of file: URL) {
            var status = stat()
            guard stat(file.path, &status) == 0 else { return nil }
            (device, number) = (status.st_dev, status.st_ino)
        }
    }

    /// Nil when that could not be told.
    let place: Place?
    private let connection: OpaquePointer

    /// Whether there is no file, or one without anything in it, which SQLite takes for a new database.
    static func isMissing(_ file: URL) -> Bool {
        var status = stat()
        if stat(file.path, &status) == 0 { return status.st_size == 0 }
        return [ENOENT, ENOTDIR].contains(errno)
    }

    /// Nil when that `isMissing`. No file is made. `patience` is how long a write waits for another, in
    /// seconds.
    init?(at file: URL, patience: Int) throws(Failure) {
        if Self.isMissing(file) { return nil }
        // Before it is opened. When another file takes its place just then, this is not the one of the
        // file that is open, and it is opened once more.
        place = Place(of: file)
        var connection: OpaquePointer?
        let opened = sqlite3_open_v2(file.path, &connection, SQLITE_OPEN_READWRITE, nil)
        guard opened == SQLITE_OK, let connection else {
            sqlite3_close(connection)
            // SQLite has one error for a file that is not there and one that may not be opened.
            if Self.isMissing(file) { return nil }
            throw Failure(code: opened, message: String(cString: sqlite3_errstr(opened)))
        }
        self.connection = connection
        try run("PRAGMA foreign_keys = ON")
        try run("PRAGMA busy_timeout = \(patience * 1000)")
    }

    deinit { sqlite3_close(connection) }

    func run(_ sql: String, _ values: [String: Parameter] = [:]) throws(Failure) {
        _ = try rows(sql, values) { _ in }
    }

    /// So many rows the last write has changed, or made.
    var changes: Int { Int(sqlite3_changes(connection)) }

    /// Another number whenever another connection has written: `PRAGMA data_version`.
    func version() throws(Failure) -> Int {
        try rows("PRAGMA data_version") { $0.integer(0) }.first ?? 0
    }

    /// What `read` makes of each row. `values` are those of the parameters, by their names: `:track`.
    func rows<Value>(
        _ sql: String, _ values: [String: Parameter] = [:], read: (Row) -> Value
    ) throws(Failure) -> [Value] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(connection, sql, -1, &statement, nil) == SQLITE_OK, let statement
        else { throw failure() }
        defer { sqlite3_finalize(statement) }
        for (name, value) in values {
            let index = sqlite3_bind_parameter_index(statement, name)
            let bound =
                switch value {
                case .text(let text): sqlite3_bind_text(statement, index, text, -1, Self.copied)
                case .integer(let number): sqlite3_bind_int64(statement, index, Int64(number))
                case .null: sqlite3_bind_null(statement, index)
                }
            guard bound == SQLITE_OK else { throw failure() }
        }
        var rows: [Value] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW: rows.append(read(Row(statement: statement)))
            case SQLITE_DONE: return rows
            default: throw failure()
            }
        }
    }

    /// All that `body` reads is of the same moment, also when the other app writes meanwhile.
    func reading<Value>(_ body: () throws -> Value) throws -> Value {
        try run("BEGIN")
        defer { try? run("ROLLBACK") }  // nothing was written
        return try body()
    }

    /// Nobody else writes meanwhile, so `body` has to be short. All of it is written, or, when it
    /// throws, nothing.
    func writing<Value>(_ body: () throws -> Value) throws -> Value {
        try run("BEGIN IMMEDIATE")
        do {
            let value = try body()
            try run("COMMIT")
            return value
        } catch {
            try? run("ROLLBACK")
            throw error
        }
    }

    /// SQLite makes a copy of a text, which is only there for the call.
    private static let copied = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    private func failure() -> Failure {
        Failure(
            code: sqlite3_extended_errcode(connection),
            message: String(cString: sqlite3_errmsg(connection)))
    }

    /// The row that a statement is at. The columns count from 0.
    struct Row {
        fileprivate let statement: OpaquePointer

        func integer(_ column: Int32) -> Int { Int(sqlite3_column_int64(statement, column)) }

        func text(_ column: Int32) -> String { textOrNil(column) ?? "" }

        func textOrNil(_ column: Int32) -> String? {
            sqlite3_column_text(statement, column).map { String(cString: $0) }
        }

        func real(_ column: Int32) -> Double { sqlite3_column_double(statement, column) }

        func realOrNil(_ column: Int32) -> Double? {
            sqlite3_column_type(statement, column) == SQLITE_NULL ? nil : real(column)
        }
    }
}
