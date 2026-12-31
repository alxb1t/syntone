import AppKit
import Testing

@testable import SyntoneViews

/// The app as a process of its own, from its start to its end: `Tests/trial`. Nobody sees it, and what it keeps
/// for itself is in the folder of the test.
@MainActor @Suite final class AppTests {
    private let folder = try! MusicFolder()
    private var started: [App] = []

    isolated deinit { for app in started { app.end() } }

    @MainActor private final class App {
        let process = Process()
        private let orders = Pipe()
        private let said: Said

        init(on folder: MusicFolder) throws {
            let products = Bundle(for: AppTests.self).bundleURL.deletingLastPathComponent()
            process.executableURL = products.appending(path: "trial")
            process.arguments = ["-volume", "0"]
            process.environment = [
                "SYNTONE_FOLDER": folder.url.path,
                // For macOS it is where `~/Library` is.
                "CFFIXED_USER_HOME": folder.url.appending(path: "home").path,
            ]
            process.standardInput = orders
            said = Said(by: process)
            // To write to one that is gone is an error then, and not the end of all tests by SIGPIPE.
            _ = fcntl(orders.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
            try process.run()
        }

        private var lines: [Substring] {
            // Without the last one, which is not whole yet, or empty.
            said.now.text.split(separator: "\n", omittingEmptySubsequences: false).dropLast()
        }

        /// What it says to that. Asked before it is there, it is asked again.
        @discardableResult func tell(_ order: String) async throws -> String {
            let clock = ContinuousClock()
            let end = clock.now + .seconds(60)
            while true {
                let before = lines.count
                let asked = clock.now
                try orders.fileHandleForWriting.write(contentsOf: Data("\(order)\n".utf8))
                try await until { lines.count > before || said.now.isOver }
                let answer = try #require(lines.dropFirst(before).first, "it has ended")
                if answer != "not yet" { return String(answer) }
                // The time of the question counts: its answer may be old, read after other tests had
                // their turn for a minute. Then it is asked once more.
                try #require(asked < end, "it does not begin")
            }
        }

        /// It is like that at once, or a moment later.
        func becomes(_ state: String, asked order: String = "how") async throws {
            let clock = ContinuousClock()
            let end = clock.now + .seconds(60)
            var asked = clock.now
            while try await tell(order) != state {
                // As in `tell`: an answer to a question from before the end may be old.
                try #require(asked < end, "it did not become \(state)")
                asked = clock.now
            }
        }

        func hasEnded() async throws {
            try await until { !process.isRunning && said.now.isOver }
            #expect(process.terminationReason == .exit && process.terminationStatus == 0)
        }

        /// Whatever it does.
        func end() {
            try? orders.fileHandleForWriting.close()
            if process.isRunning { kill(process.processIdentifier, SIGKILL) }
            process.waitForItsEnd()
        }
    }

    private func start() throws -> App {
        let app = try App(on: folder)
        started.append(app)
        return app
    }

    /// The test that tells it something then fails, and the others run on.
    @Test func oneThatHasEndedTooEarlyDoesNotEndTheTests() async throws {
        let app = try start()
        kill(app.process.processIdentifier, SIGKILL)
        try await until { !app.process.isRunning }
        await #expect(throws: (any Error).self) { try await app.tell("how") }
    }

    private let track = PlayerSuite.tone("one", 0, 0, seconds: 1)

    /// As the library has it.
    private var isLiked: Bool {
        get throws {
            try folder.value("SELECT liked FROM verdicts WHERE track = '\(track.id)'") == "1"
        }
    }

    enum Way: CaseIterable { case key, signal }

    /// Cmd-Q, and what `make install-mac` does. The server holds the library meanwhile.
    @Test(arguments: Way.allCases)
    func itEndsOnceWhatWasPressedLastIsSaved(way: Way) async throws {
        try folder.addLibrary(of: [track])
        let app = try start()
        #expect(try await app.tell("how") == "open, saved")
        let server = try folder.beginWriting("UPDATE meta SET schema_version = schema_version")
        #expect(try await app.tell("like") == "open, saving")
        switch way {
        case .key: #expect(try await app.tell("cmd-q") == "quits")
        case .signal: kill(app.process.processIdentifier, SIGTERM)
        }
        try await app.becomes("open, saving, ending")
        for _ in 0..<20 { #expect(try await app.tell("how") == "open, saving, ending") }
        #expect(try !isLiked)

        try server.commit()
        try await app.hasEnded()
        #expect(try isLiked)
    }

    @Test(arguments: Way.allCases)
    func withNothingToSaveItEndsAtOnce(way: Way) async throws {
        try folder.addLibrary(of: [track])
        let app = try start()
        // Without its window it is as much an app.
        #expect(try await app.tell("close") == "closed, saved")
        switch way {
        case .key: #expect(try await app.tell("cmd-q") == "quits")
        case .signal: kill(app.process.processIdentifier, SIGTERM)
        }
        try await app.hasEnded()
    }

    /// macOS gives the keyboard to the window of an app that has started, and that of this app may have it
    /// without the app in front. In a trial it would take the keys of whoever sits at this Mac and types.
    @Test func aTrialTakesTheKeyboardFromNobody() async throws {
        try folder.addLibrary(of: [track])
        let app = try start()
        #expect(try await app.tell("how") == "open, saved")
        #expect(try await app.tell("keys") == "no")

        try await app.tell("close")
        #expect(try await app.tell("click") == "open, saved")
        #expect(try await app.tell("keys") == "no")
        try await app.tell("cmd-q")
        try await app.hasEnded()
    }

    @Test func startedOnceMoreItLeavesAndTheFirstOneOpensItsWindow() async throws {
        try folder.addLibrary(of: [track])
        let first = try start()
        #expect(try await first.tell("close") == "closed, saved")
        let second = try start()
        try await second.hasEnded()
        try await first.becomes("open, saved")
        #expect(first.process.isRunning)

        // The next one is the only one again.
        try await first.tell("cmd-q")
        try await first.hasEnded()
        let third = try start()
        #expect(try await third.tell("how") == "open, saved")
    }

    /// Whoever starts it wants it to be there, also when it was asked to end a moment before: by another copy
    /// of it, or by its icon.
    @Test(arguments: [true, false])
    func startedOnceMoreWhileItWaitsForTheLastSaveItStays(byACopy: Bool) async throws {
        try folder.addLibrary(of: [track])
        let first = try start()
        try await first.tell("close")
        let server = try folder.beginWriting("UPDATE meta SET schema_version = schema_version")
        #expect(try await first.tell("like") == "closed, saving")
        try await first.tell("cmd-q")
        try await first.tell("cmd-q")  // twice is as once

        if byACopy {
            try await start().hasEnded()
        } else {
            #expect(try await first.tell("click").hasPrefix("open, saving"))
        }
        try await first.becomes("open, saving")
        try server.commit()
        try await first.becomes("open, saved")
        #expect(try isLiked)

        try await first.tell("cmd-q")
        try await first.hasEnded()
    }

    /// `make install-mac` may ask it while it waits already. That is called off with the rest.
    @Test func askedToEndInTwoWaysAndStartedOnceMoreItStays() async throws {
        try folder.addLibrary(of: [track])
        let app = try start()
        #expect(try await app.tell("how") == "open, saved")
        let server = try folder.beginWriting("UPDATE meta SET schema_version = schema_version")
        #expect(try await app.tell("like") == "open, saving")
        try await app.tell("cmd-q")
        try await app.becomes("open, saving, ending")
        kill(app.process.processIdentifier, SIGTERM)
        try await app.becomes("yes", asked: "asked")

        try await app.tell("click")
        try await app.becomes("open, saving")
        for _ in 0..<20 { #expect(try await app.tell("how") == "open, saving") }
        try server.commit()
        try await app.becomes("open, saved")

        // Asked later it ends.
        kill(app.process.processIdentifier, SIGTERM)
        try await app.hasEnded()
    }
}
