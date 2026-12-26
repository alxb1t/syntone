import AppKit
import SyntoneKit
import SyntoneViews

/// AppKit starts it and not SwiftUI, for the window is a class of its own: `PlayerWindow`.
@main @MainActor final class SyntoneApp: NSObject, NSApplicationDelegate {
    private let player: Player
    private let controlCentre: ControlCentre
    private let sleep: Sleep
    private let window: PlayerWindow

    static func main() {
        let application = NSApplication.shared
        let app = SyntoneApp()
        application.delegate = app
        application.mainMenu = .main()
        withExtendedLifetime(app) { application.run() }
    }

    private override init() {
        let folder = LibraryFile.folder(ProcessInfo.processInfo.environment)
        player = Player(library: LibraryFile(in: folder), output: Output(), defaults: .standard)
        controlCentre = ControlCentre(for: player)
        sleep = Sleep(pausing: player)
        window = PlayerWindow(for: player)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate()
        Task { await player.load() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
