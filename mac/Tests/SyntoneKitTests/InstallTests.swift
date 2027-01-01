import Foundation
import Testing

/// `make install-mac`, with an app that only waits in place of the real one, and folders of the test.
@MainActor @Suite final class InstallTests {
    private let folder = try! MusicFolder()
    private var running: [Process] = []

    /// Whatever they do, and only those that still run.
    isolated deinit { for app in running { app.send(SIGKILL) } }

    /// Its program says when it was asked to end, and does so a little later, as one that has to save first.
    private static let program = """
        #include <signal.h>
        #include <stdio.h>
        #include <unistd.h>
        static volatile sig_atomic_t asked = 0;
        static void ask(int signal) { asked = 1; }
        int main(int count, char **arguments) {
            signal(SIGTERM, count > 2 ? SIG_IGN : ask);
            puts("runs");
            fflush(stdout);
            while (!asked) usleep(10000);
            usleep(300000);
            fclose(fopen(arguments[1], "w"));
        }
        """

    /// An app of this version, which is not in any place of macOS.
    private func app(_ version: String, id: String = "test.syntone.stand-in", in place: String)
        async throws -> URL
    {
        let app = folder.url.appending(path: "\(place)/Syntone.app")
        let programs = app.appending(path: "Contents/MacOS")
        try FileManager.default.createDirectory(at: programs, withIntermediateDirectories: true)
        let info = [
            "CFBundleIdentifier": id, "CFBundleExecutable": "syntone", "CFBundleVersion": version,
        ]
        try (info as NSDictionary).write(to: app.appending(path: "Contents/Info.plist"))
        let source = folder.url.appending(path: "program.c")
        try Self.program.write(to: source, atomically: true, encoding: .utf8)
        let built = try await run(
            "/usr/bin/cc", source.path, "-o", programs.appending(path: "syntone").path)
        try #require(built.code == 0, "\(built.said)")
        return app
    }

    /// `mv`, when a test has one of its own, takes the place of that of macOS.
    private func run(_ program: String, _ arguments: String..., mv: String? = nil) async throws
        -> (code: Int32, said: String)
    {
        var changes = ["PATIENCE": "1"]
        if let mv {
            let programs = folder.url.appending(path: "programs-\(UUID())")
            changes["PATH"] = "\(programs.path):/usr/bin:/bin:/usr/sbin"
            let file = programs.appending(path: "mv")
            try FileManager.default.createDirectory(
                at: programs, withIntermediateDirectories: true)
            try "#!/bin/sh\n\(mv)\n".write(to: file, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes(
                [.posixPermissions: 0o755], ofItemAtPath: file.path)
        }

        let process = Process()
        process.executableURL = URL(filePath: program)
        process.arguments = arguments
        process.currentDirectoryURL = MusicFolder.repository
        // Those of the `make` that runs the tests are not meant for another one.
        process.environment = ProcessInfo.processInfo.environment
            .filter { !$0.key.hasPrefix("MAKE") && $0.key != "MFLAGS" }
            .merging(changes) { $1 }
        let said = Said(by: process)
        try process.run()
        try await until { said.now.isOver && !process.isRunning }
        return (process.terminationStatus, said.now.text)
    }

    private func install(
        _ app: URL, in folder: URL, mv: String? = nil
    ) async throws -> (code: Int32, said: String) {
        try await run("/bin/sh", "mac/install.sh", app.path, folder.path, mv: mv)
    }

    private func version(in folder: URL) -> String? {
        let info = folder.appending(path: "Syntone.app/Contents/Info.plist")
        return NSDictionary(contentsOf: info)?["CFBundleVersion"] as? String
    }

    /// Runs it, and gives the file that is there once it has ended as it was asked to.
    private func start(_ app: URL, stubborn: Bool = false) async throws -> (Process, URL) {
        let ended = folder.url.appending(path: "ended-\(UUID())")
        let process = Process()
        process.executableURL = app.appending(path: "Contents/MacOS/syntone")
        process.arguments = [ended.path] + (stubborn ? ["stubborn"] : [])
        let said = Said(by: process)
        try process.run()
        running.append(process)
        try await until { said.now.text.contains("runs") }
        return (process, ended)
    }

    private func applications() throws -> URL {
        let url = folder.url.appending(path: "My Applications")
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func names(in folder: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted()
    }

    /// By then its number may be that of a program of whoever sits at this Mac.
    @Test func oneThatHasEndedIsSentNoSignalAndOneThatRunsIs() async throws {
        let ended = Process()
        ended.executableURL = URL(filePath: "/usr/bin/true")
        try ended.run()
        ended.waitForItsEnd()
        #expect(!ended.send(SIGKILL))

        let (stubborn, _) = try await start(try await app("1", in: "new"), stubborn: true)
        #expect(stubborn.send(SIGKILL))
        stubborn.waitForItsEnd()
        #expect(stubborn.terminationReason == .uncaughtSignal)
    }

    @Test func theAppIsInTheFolderAndNothingElse() async throws {
        let (new, applications) = (try await app("1", in: "new"), try applications())
        let done = try await install(new, in: applications)
        #expect(done.code == 0, "\(done.said)")
        #expect(version(in: applications) == "1")
        #expect(try names(in: applications) == ["Syntone.app"])
        #expect(version(in: new.deletingLastPathComponent()) == "1")
        _ = try await start(applications.appending(path: "Syntone.app"))
    }

    /// The one that runs from another place is not asked anything.
    @Test func anOlderCopyThatRunsIsAskedToEndAndReplaced() async throws {
        let applications = try applications()
        let old = try await app("1", in: "My Applications")
        let elsewhere = try await app("1", in: "elsewhere")
        let (process, ended) = try await start(old)
        let (other, _) = try await start(elsewhere)

        let done = try await install(try await app("2", in: "new"), in: applications)
        #expect(done.code == 0, "\(done.said)")
        #expect(!process.isRunning)
        #expect(FileManager.default.fileExists(atPath: ended.path))
        #expect(version(in: applications) == "2")
        #expect(try names(in: applications) == ["Syntone.app"])
        #expect(done.said.contains("open it again"))
        #expect(other.isRunning)
        #expect(version(in: elsewhere.deletingLastPathComponent()) == "1")
    }

    @Test func oneThatDoesNotEndStaysAsItWas() async throws {
        let applications = try applications()
        let (process, _) = try await start(
            try await app("1", in: "My Applications"), stubborn: true)
        let done = try await install(try await app("2", in: "new"), in: applications)
        #expect(done.code != 0)
        #expect(done.said.contains("Quit it"))
        #expect(process.isRunning)
        #expect(version(in: applications) == "1")
        #expect(try names(in: applications) == ["Syntone.app"])
    }

    /// Ctrl-C, Ctrl-\ or a terminal that is closed, at the one moment at which neither has its name.
    @Test(arguments: ["INT", "QUIT", "HUP", "TERM"])
    func stoppedBetweenTheTwoItLeavesTheOlderOne(signal: String) async throws {
        let applications = try applications()
        _ = try await app("1", in: "My Applications")
        let done = try await install(
            try await app("2", in: "new"), in: applications,
            mv: """
                /bin/mv "$@" || exit 1
                case $2 in */old) kill -\(signal) $PPID ;; esac
                """)
        #expect(done.code == 130)
        #expect(version(in: applications) == "1")
        #expect(try names(in: applications) == ["Syntone.app"])
    }

    @Test func aNewOneThatCannotBeMovedInLeavesTheOlderOne() async throws {
        let applications = try applications()
        _ = try await app("1", in: "My Applications")
        let done = try await install(
            try await app("2", in: "new"), in: applications,
            mv: "case $1 in */new) exit 1 ;; esac; exec /bin/mv \"$@\"")
        #expect(done.code != 0)
        #expect(version(in: applications) == "1")
        #expect(try names(in: applications) == ["Syntone.app"])
    }

    /// Then it tells where it is.
    @Test func theOlderOneIsNotDeletedWhenItCannotBeMovedBack() async throws {
        let applications = try applications()
        _ = try await app("1", in: "My Applications")
        let done = try await install(
            try await app("2", in: "new"), in: applications,
            mv: "case $1 in */new | */old) exit 1 ;; esac; exec /bin/mv \"$@\"")
        #expect(done.code != 0)
        let name = try #require(try names(in: applications).first)
        let old = applications.appending(path: "\(name)/old")
        let info = NSDictionary(contentsOf: old.appending(path: "Contents/Info.plist"))
        #expect(info?["CFBundleVersion"] as? String == "1")
        #expect(done.said.contains(old.path), "\(done.said)")
    }

    @Test func anotherAppOfThatNameIsNotReplaced() async throws {
        let applications = try applications()
        _ = try await app("7", id: "test.another", in: "My Applications")
        let done = try await install(try await app("2", in: "new"), in: applications)
        #expect(done.code != 0)
        #expect(version(in: applications) == "7")
    }

    @Test func aFolderThatIsNotThereIsNotMade() async throws {
        let done = try await install(
            try await app("2", in: "new"), in: folder.url.appending(path: "nowhere"))
        #expect(done.code != 0)
        #expect(!FileManager.default.fileExists(atPath: folder.url.path + "/nowhere"))
    }

    /// `make -n` only says what it would do.
    @Test func makeInstallsToApplicationsUnlessAFolderIsNamed() async throws {
        let usual = try await run("/usr/bin/make", "-n", "install-mac")
        #expect(usual.code == 0)
        #expect(usual.said.contains("mac/install.sh mac/.build/Syntone.app \"/Applications\"\n"))
        #expect(usual.said.contains("--configuration release"))
        let named = try await run("/usr/bin/make", "-n", "install-mac", "TO=/some where/else")
        #expect(named.said.contains("mac/install.sh mac/.build/Syntone.app \"/some where/else\"\n"))
        #expect(!named.said.contains("/Applications"))
    }
}
