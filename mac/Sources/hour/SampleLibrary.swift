import AVFoundation
import SQLite3

/// A library of tracks that sound like nothing much and are as large as real ones: 48 kHz, 24 bit,
/// stereo, with a beat.
enum SampleLibrary {
    struct Failure: Error { let message: String }

    static let count = 12

    /// `schema` is `sample/library.sql`. The longest track lasts `longest` seconds, the shortest 0.6 of
    /// it.
    static func make(in folder: URL, schema: URL, longest: Double) async throws {
        try FileManager.default.createDirectory(
            at: folder.appending(path: "library"), withIntermediateDirectories: true)
        var sql = "PRAGMA journal_mode = WAL;" + (try String(contentsOf: schema, encoding: .utf8))
        sql +=
            "DELETE FROM tracks; UPDATE player SET category = NULL; UPDATE moods SET pulse = 'Medium';"
        try await withThrowingTaskGroup { group in
            for i in 0..<count {
                let id = "20260301-0900\(10 + i)-hour"
                let length = longest * (0.6 + 0.4 * Double(i) / Double(count - 1))
                let beats = stride(from: 0, to: length, by: 0.5).map { "\($0)" }.joined(
                    separator: ",")
                sql += """
                    INSERT INTO tracks VALUES ('\(id)', 'Track \(i + 1)', 'Electronic', 'Calm',
                        NULL, '', 0, '', 120, 0, '2026-03-01T09:00:\(10 + i)Z', \(length), 48000,
                        NULL, 120, -16, '[\(beats)]', NULL);
                    INSERT INTO verdicts (track, liked) VALUES ('\(id)', 0);
                    """
                let file = folder.appending(path: "library/\(id).flac")
                group.addTask { try await write(file, seconds: length, seed: i) }
            }
            try await group.waitForAll()
        }
        try run(sql, on: folder.appending(path: "syntone.db"))
    }

    /// A chord and a quiet noise, which leaves a FLAC file as large as that of music.
    @concurrent private static func write(_ file: URL, seconds: Double, seed: Int) async throws {
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatFLAC, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2,
            AVEncoderBitDepthHintKey: 24,
        ]
        let audio = try AVAudioFile(forWriting: file, settings: settings)
        defer { audio.close() }
        let piece = 48_000
        let buffer = AVAudioPCMBuffer(
            pcmFormat: audio.processingFormat, frameCapacity: AVAudioFrameCount(piece))!
        var noise = UInt32(truncatingIfNeeded: seed + 1)
        let turns = [1, 1.26, 1.5, 2].map { 2 * .pi * 110 * (1 + Double(seed) / 12) * $0 / 48_000 }
        for from in stride(from: 0, to: Int(seconds * 48_000), by: piece) {
            let count = min(piece, Int(seconds * 48_000) - from)
            buffer.frameLength = AVAudioFrameCount(count)
            for i in 0..<count {
                let chord = turns.reduce(0) { $0 + sin($1 * Double(from + i)) } * 0.08
                for channel in 0..<2 {
                    noise = noise &* 1_664_525 &+ 1_013_904_223
                    let hiss = Double(Int32(bitPattern: noise)) / 2_147_483_648 * 0.02
                    buffer.floatChannelData![channel][i] = Float(chord + hiss)
                }
            }
            try audio.write(from: buffer)
        }
    }

    private static func run(_ sql: String, on database: URL) throws {
        var connection: OpaquePointer?
        defer { sqlite3_close(connection) }
        guard sqlite3_open(database.path, &connection) == SQLITE_OK,
            sqlite3_exec(connection, sql, nil, nil, nil) == SQLITE_OK
        else { throw Failure(message: String(cString: sqlite3_errmsg(connection))) }
    }
}
