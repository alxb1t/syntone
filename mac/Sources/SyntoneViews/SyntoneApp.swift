import AppKit
import SyntoneKit

/// The app from its start to its end. AppKit starts it and not SwiftUI, for the window is a class of its own:
/// `PlayerWindow`. It is in the menu bar alone, and runs on while the window is closed.
@MainActor public final class SyntoneApp: NSObject, NSApplicationDelegate {
    package let player: Player
    package let window: PlayerWindow
    private let sleep: Sleep
    /// Nobody sees a trial, and it takes nothing that whoever sits at this Mac may be using.
    private let isTrial: Bool
    private var controlCentre: ControlCentre?
    private var menuBar: (any MenuBarPlace)?
    /// It waits for the last save, and then the app ends.
    private var ending: Task<Void, Never>?
    /// By a signal, and nobody has asked for the window since.
    package private(set) var isAskedToEnd = false
    /// `make install-mac` asks a copy that runs to end by this.
    private let endSignal = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)

    /// Returns when another copy plays the library already. Else the app ends the process.
    public static func start() {
        start(LibraryFile(in: folder), isTrial: false)
    }

    /// The same without an item in the menu bar and the media keys, and with a window that is not
    /// seen: a test starts it as a process of its own. A save waits so many seconds for the other app.
    package static func startTrial(patience: Int) {
        start(LibraryFile(in: folder, patience: patience), isTrial: true)
    }

    private static var folder: URL { LibraryFile.folder(ProcessInfo.processInfo.environment) }

    private static func start(_ library: LibraryFile, isTrial: Bool) {
        NSApplication.drawTextAsDesigned()
        let copy = OnlyCopy(playing: folder)
        let application = NSApplication.shared
        application.setActivationPolicy(isTrial ? .prohibited : .accessory)
        guard comesFirst(copy) else { return }
        let app = SyntoneApp(playing: library, isTrial: isTrial)
        copy.onAsked = app.open
        application.delegate = app
        application.mainMenu = .main()
        withExtendedLifetime((app, copy)) { application.run() }
    }

    /// False when another copy plays this library, which shows its window then. That one may be about to
    /// end, so this one waits for a moment.
    private static func comesFirst(_ copy: OnlyCopy) -> Bool {
        if copy.isTheOne() { return true }
        copy.ask()
        for _ in 0..<10 {
            Thread.sleep(forTimeInterval: 0.1)
            if copy.isTheOne() { return true }
        }
        return false
    }

    private init(playing library: LibraryFile, isTrial: Bool) {
        self.isTrial = isTrial
        player = Player(library: library, output: Output(), defaults: .standard)
        window = isTrial ? UnseenWindow(for: player) : PlayerWindow(for: player)
        if isTrial {
            window.alphaValue = 0
            window.ignoresMouseEvents = true
        }
        sleep = Sleep(pausing: player)
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        if !isTrial { controlCentre = ControlCentre(for: player) }
        menuBar = isTrial ? NoMenuBar(for: window) : SystemMenuBar(for: window)
        signal(SIGTERM, SIG_IGN)
        endSignal.setEventHandler { [self] in
            isAskedToEnd = true
            // Not from the main queue itself: it would stand still while the app waits for the last save.
            // When it waits already, this runs only once that was called off, and this was with it.
            RunLoop.main.perform {
                MainActor.assumeIsolated {
                    if self.isAskedToEnd { NSApplication.shared.terminate(nil) }
                }
            }
        }
        endSignal.resume()
        // Whoever opens it wants to see it. At a login nobody has.
        if !Self.isStartedAtLogin { menuBar?.open() }
        Task { await player.load() }
    }

    /// Whoever asks for its window wants the app to be there: when it is about to end it stays. A copy that was
    /// started meanwhile has left by then, and there would be none.
    private func open() {
        isAskedToEnd = false
        if let ending {
            ending.cancel()
            self.ending = nil
            NSApplication.shared.reply(toApplicationShouldTerminate: false)
        }
        menuBar?.open()
    }

    /// macOS says so while the app starts.
    private static var isStartedAtLogin: Bool {
        NSAppleEventManager.shared().currentAppleEvent?
            .paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    }

    /// Its icon in Applications was opened again.
    public func applicationShouldHandleReopen(
        _ sender: NSApplication, hasVisibleWindows: Bool
    ) -> Bool {
        open()
        return false
    }

    /// What was pressed last is saved first, and where the track is. The library may be in use, and then that
    /// takes a moment.
    public func applicationShouldTerminate(
        _ sender: NSApplication
    ) -> NSApplication.TerminateReply {
        player.keepPlace()
        guard player.isSaving else { return .terminateNow }
        // Asked twice it waits once.
        ending =
            ending
            ?? Task {
                await player.saved()
                if !Task.isCancelled { sender.reply(toApplicationShouldTerminate: true) }
            }
        return .terminateLater
    }

    public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

/// The window of a trial, which nobody sees. macOS gives the keyboard to the window of an app that has
/// started, and this one refuses it: the keys are those of whoever sits at the Mac.
private final class UnseenWindow: PlayerWindow {
    override var canBecomeKey: Bool { false }
}
