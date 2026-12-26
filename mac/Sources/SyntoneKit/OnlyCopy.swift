import CryptoKit
import Foundation

/// Sees to it that one copy of the app at most plays a library, wherever the copies lie on the disk. The one
/// that has it keeps a file locked for as long as it runs; macOS lets go of it however that ends. The file is
/// not in the music folder, which belongs to the server too.
@MainActor public final class OnlyCopy: NSObject {
    /// Another copy was started. The operator wants to see this one.
    public var onAsked: () -> Void = {}

    /// The library, by a name that is the same whichever way its folder is named.
    private let name: String
    private let file: URL
    /// The open file, once it is locked. Nil too where that is not possible.
    private var lock: Int32?

    private static let asking = Notification.Name("io.github.alxb1t.syntone.come-forward")

    /// Of all copies that play the library in this folder.
    public convenience init(playing library: URL) {
        self.init(
            playing: library, keptIn: .applicationSupportDirectory.appending(path: "syntone"))
    }

    init(playing library: URL, keptIn folder: URL) {
        let path = Self.path(of: library)
        name = SHA256.hash(data: Data(path.utf8)).prefix(8).map { String(format: "%02x", $0) }
            .joined()
        file = folder.appending(path: "\(name).lock")
        super.init()
        // In the menu bar the app is never in front, and by itself macOS would wait for that.
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(comeForward), name: Self.asking, object: name,
            suspensionBehavior: .deliverImmediately)
    }

    isolated deinit {
        DistributedNotificationCenter.default().removeObserver(self)
        if let lock { close(lock) }
    }

    /// Whether this is the copy that plays the library. It becomes that when no other one is.
    public func isTheOne() -> Bool {
        if lock != nil { return true }
        try? FileManager.default.createDirectory(
            at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let opened = open(file.path, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
        guard opened >= 0 else { return true }
        guard flock(opened, LOCK_EX | LOCK_NB) == 0 else {
            let isTaken = errno == EWOULDBLOCK
            close(opened)
            return !isTaken
        }
        lock = opened
        let number = Data("\(getpid())\n".utf8)
        ftruncate(opened, 0)
        _ = number.withUnsafeBytes { pwrite(opened, $0.baseAddress, $0.count, 0) }
        return true
    }

    /// The process of the copy that does.
    public var other: pid_t? {
        (try? String(contentsOf: file, encoding: .utf8)).flatMap {
            pid_t($0.trimmingCharacters(in: .whitespacesAndNewlines))
        }
    }

    /// Asks that one to show its window.
    public func ask() {
        DistributedNotificationCenter.default().postNotificationName(
            Self.asking, object: name, deliverImmediately: true)
    }

    @objc private func comeForward() { if lock != nil { onAsked() } }

    /// As macOS writes it, without links. What does not exist yet has only the name it was given.
    private static func path(of folder: URL) -> String {
        var (there, rest) = (folder.standardizedFileURL, [String]())
        while there.path != "/", (try? there.checkResourceIsReachable()) != true {
            rest.insert(there.lastPathComponent, at: 0)
            there.deleteLastPathComponent()
        }
        there.resolveSymlinksInPath()
        let known = try? there.resourceValues(forKeys: [.canonicalPathKey]).canonicalPath
        let path = ([known ?? there.path] + rest).joined(separator: "/")
        // Nor does the disk tell a capital letter from a small one.
        return path.lowercased()
    }
}
