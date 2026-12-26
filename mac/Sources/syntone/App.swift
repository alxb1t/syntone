import AppKit
import SyntoneKit
import SyntoneViews

/// AppKit starts it and not SwiftUI, for the window is a class of its own: `PlayerWindow`. It runs on without
/// the window, in the menu bar: `Presence`.
@main @MainActor final class SyntoneApp: NSObject, NSApplicationDelegate {
    private let player: Player
    private let controlCentre: ControlCentre
    private let sleep: Sleep
    private let presence: Presence
    private var menuBar: MenuBar?
    /// `make install-mac` asks a copy that runs to end by this.
    private let endSignal = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)

    static func main() {
        NSApplication.drawTextAsDesigned()
        let folder = LibraryFile.folder(ProcessInfo.processInfo.environment)
        let copy = OnlyCopy(playing: folder)
        let application = NSApplication.shared
        guard comesFirst(copy) else { return }
        let app = SyntoneApp(playing: folder)
        copy.onAsked = app.presence.open
        application.delegate = app
        application.mainMenu = .main()
        withExtendedLifetime((app, copy)) { application.run() }
    }

    /// False when another copy plays this library, which shows its window then. That one may be about to
    /// end, so this one waits for a moment.
    private static func comesFirst(_ copy: OnlyCopy) -> Bool {
        if copy.isTheOne() { return true }
        // macOS lets no app come to the front but by the one that is there.
        if let other = copy.other.flatMap(NSRunningApplication.init(processIdentifier:)) {
            NSApplication.shared.yieldActivation(to: other)
            other.activate(from: .current)
        }
        copy.ask()
        for _ in 0..<10 {
            Thread.sleep(forTimeInterval: 0.1)
            if copy.isTheOne() { return true }
        }
        return false
    }

    private init(playing folder: URL) {
        player = Player(library: LibraryFile(in: folder), output: Output(), defaults: .standard)
        controlCentre = ControlCentre(for: player)
        sleep = Sleep(pausing: player)
        presence = Presence(of: PlayerWindow(for: player))
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        menuBar = MenuBar(
            for: player, open: presence.open, quit: { NSApplication.shared.terminate(nil) })
        signal(SIGTERM, SIG_IGN)
        endSignal.setEventHandler {
            // Not from the main queue itself: it would stand still while the app waits for the last save.
            RunLoop.main.perform {
                MainActor.assumeIsolated { NSApplication.shared.terminate(nil) }
            }
        }
        endSignal.resume()
        presence.begin()
        Task { await player.load() }
    }

    /// It was started again, or its icon in the Dock was clicked.
    func applicationShouldHandleReopen(
        _ sender: NSApplication, hasVisibleWindows: Bool
    ) -> Bool {
        presence.open()
        return false
    }

    /// What was pressed last is saved first. The library may be in use, and then that takes a moment.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard player.isSaving else { return .terminateNow }
        Task {
            await player.saved()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
