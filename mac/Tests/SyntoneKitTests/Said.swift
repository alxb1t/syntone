import Foundation
import Synchronization

/// What a program has said so far. It is read for as long as the program runs, or that would have to wait.
final class Said: Sendable {
    private let all = Mutex((bytes: Data(), isOver: false))

    /// Before it runs.
    init(by process: Process) {
        let output = Pipe()
        process.standardOutput = output
        process.standardError = output
        output.fileHandleForReading.readabilityHandler = { [self] output in
            let bytes = output.availableData
            if bytes.isEmpty { output.readabilityHandler = nil }
            all.withLock {
                $0.bytes += bytes
                $0.isOver = bytes.isEmpty
            }
        }
    }

    /// `isOver` once nobody can say anything any more.
    var now: (text: String, isOver: Bool) {
        all.withLock { (String(decoding: $0.bytes, as: UTF8.self), $0.isOver) }
    }
}

extension Process {
    /// As `waitUntilExit`, which has missed the end on a busy Mac, and then waits for good.
    func waitForItsEnd() {
        while isRunning { usleep(1_000) }
    }

    /// A signal for it, by its number, and only while it runs: once it has ended, macOS gives that number
    /// to a program of somebody else. False when none was sent.
    @discardableResult func send(_ signal: Int32) -> Bool {
        isRunning && kill(processIdentifier, signal) == 0
    }
}
