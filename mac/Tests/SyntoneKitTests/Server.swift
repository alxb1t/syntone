import Foundation
import Synchronization
import Testing

/// The real server on a music folder, started as `make start` does it, but that it reads no `.env` and
/// can rent nothing. It is gone after the test, also when the test itself is killed.
final class Server {
    private let process = Process()
    /// The server runs until this is closed, by us or by our end.
    private let leash = Pipe()
    private let address: URL

    init(in folder: URL) async throws {
        // `uv` passes the signal on, and the server ends in order.
        let script = """
            uv run --locked syntone start & server=$!
            cat > /dev/null
            kill $server; wait $server
            """
        process.executableURL = URL(filePath: "/bin/sh")
        process.arguments = ["-c", script]
        process.currentDirectoryURL = MusicFolder.repository
        process.environment = ProcessInfo.processInfo.environment
            .filter { !$0.key.hasPrefix("SYNTONE_") && $0.key != "RUNPOD_API_KEY" }
            .merging(
                ["SYNTONE_FOLDER": folder.path, "SYNTONE_PORT": "0", "SYNTONE_RENT": "0"]
            ) { $1 }
        let output = Pipe()
        process.standardInput = leash
        process.standardOutput = output
        process.standardError = output
        try process.run()

        var said = ""
        for try await line in output.fileHandleForReading.bytes.lines {
            said += line + "\n"
            if let found = try /http:\/\/127\.0\.0\.1:\d+/.firstMatch(in: line) {
                address = URL(string: String(found.output))!
                return
            }
        }
        address = folder
        Issue.record("the server ended before it was there:\n\(said)")
        throw CancellationError()
    }

    deinit {
        try? leash.fileHandleForWriting.close()
        process.waitUntilExit()
    }

    /// What it answers, and nothing when it has nothing to say.
    @discardableResult func ask(
        _ method: String, _ path: String, _ body: String? = nil
    ) async throws -> Data {
        var request = URLRequest(url: address.appending(path: path))
        request.httpMethod = method
        request.httpBody = body.map { Data($0.utf8) }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (answer, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        try #require((200..<300).contains(status), "\(method) \(path): \(status)")
        return answer
    }

    struct Track: Decodable {
        let id: String
        let name: String
        let liked: Bool
    }

    private struct Library: Decodable {
        let tracks: [Track]
    }

    /// The tracks that the web app has when it reads them now.
    func tracks() async throws -> [Track] {
        try JSONDecoder().decode(Library.self, from: await ask("GET", "api/player")).tracks
    }
}
