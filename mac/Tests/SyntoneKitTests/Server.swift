import Foundation
import Testing

/// The real server on a music folder, started as `make start` does it, but that it reads no `.env` and
/// can rent nothing. It is asked as by a browser that has opened its link, or it would take no write. It is
/// gone after the test, also when the test itself is killed.
final class Server {
    private let process = Process()
    /// The server runs until this is closed, by us or by our end.
    private let leash = Pipe()
    private(set) var address: URL
    /// It has the key of the server in it, which is to be in no log and no list of programs.
    private(set) var link: URL
    /// It has the cookie that came by the link, in memory only.
    private let session = URLSession(configuration: .ephemeral)

    /// Why there is no server, with all that it said.
    struct NotThere: Error, CustomStringConvertible {
        let description: String
    }

    /// `command` starts it. Without its link after so long there is none: nobody may be there to stop a
    /// test that waits for good.
    init(
        in folder: URL, command: String = "uv run --locked syntone start",
        patience: Duration = .seconds(120)
    ) async throws {
        // `uv` passes the signal on, and the server ends in order. When it ends by itself, so does this,
        // and nothing holds its output open.
        let script = """
            exec 3<&0
            \(command) 3<&- & server=$!
            { cat <&3; kill $server; } > /dev/null 2>&1 & leash=$!
            exec 3<&-
            wait $server; kill $leash 2> /dev/null; wait $server
            """
        process.executableURL = URL(filePath: "/bin/sh")
        process.arguments = ["-c", script]
        process.currentDirectoryURL = MusicFolder.repository
        process.environment = ProcessInfo.processInfo.environment
            .filter { !$0.key.hasPrefix("SYNTONE_") && $0.key != "RUNPOD_API_KEY" }
            .merging(
                ["SYNTONE_FOLDER": folder.path, "SYNTONE_PORT": "0", "SYNTONE_RENT": "0"]
            ) { $1 }
        address = folder
        link = folder
        process.standardInput = leash
        let said = Said(by: process)
        try process.run()

        let clock = ContinuousClock()
        let end = clock.now + patience
        while true {
            let (text, isOver) = said.now
            // The whole line, or a part of the key could be missing.
            let line = /Open Syntone: ((http:\/\/127\.0\.0\.1:\d+)\/\S+)\n/
            if let found = try line.firstMatch(in: text) {
                link = URL(string: String(found.1))!
                address = URL(string: String(found.2))!
                try await openLink()
                return
            }
            if isOver {
                throw NotThere(description: "the server ended before it was there:\n\(text)")
            }
            if clock.now > end {
                throw NotThere(description: "no server after \(patience). It said:\n\(text)")
            }
            try await clock.sleep(for: .milliseconds(20))
        }
    }

    /// It leads on to the app, which is shown only to who has the key by then.
    private func openLink() async throws {
        let status: Int
        do {
            status = Self.status(of: try await session.data(from: link).1)
        } catch {
            // The error itself would tell the link.
            throw NotThere(description: "its link did not open: \(error.localizedDescription)")
        }
        if status != 200 { throw NotThere(description: "its link did not let us in: \(status)") }
    }

    private static func status(of response: URLResponse) -> Int {
        (response as? HTTPURLResponse)?.statusCode ?? 0
    }

    deinit {
        session.invalidateAndCancel()
        try? leash.fileHandleForWriting.close()
        process.waitForItsEnd()
    }

    /// What it answers, and nothing when it has nothing to say.
    @discardableResult func ask(
        _ method: String, _ path: String, _ body: String? = nil
    ) async throws -> Data {
        var request = URLRequest(url: address.appending(path: path))
        request.httpMethod = method
        request.httpBody = body.map { Data($0.utf8) }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (answer, response) = try await session.data(for: request)
        let status = Self.status(of: response)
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
