import AppKit

/// Where the app is seen: with its window it is in the Dock too, and without it only in the menu bar.
@MainActor public final class Presence: NSObject, NSWindowDelegate {
    private let window: NSWindow
    private let desktop: Desktop

    public convenience init(of window: PlayerWindow) { self.init(of: window, on: .system) }

    init(of window: NSWindow, on desktop: Desktop) {
        (self.window, self.desktop) = (window, desktop)
        super.init()
        window.delegate = self
    }

    /// The app has started. macOS brings it to the front by itself, unless it was asked not to.
    public func begin() {
        desktop.showInDock(true)
        window.makeKeyAndOrderFront(nil)
    }

    /// The window as it was, before all others.
    public func open() {
        desktop.showInDock(true)
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        desktop.comeToFront()
    }

    public func windowWillClose(_ notification: Notification) {
        desktop.showInDock(false)
        desktop.giveWay()
    }
}

/// What the app asks of macOS for that. A test answers in its place.
@MainActor struct Desktop {
    /// Its icon there, and its menus in the menu bar.
    let showInDock: (Bool) -> Void
    let comeToFront: () -> Void
    /// The app that was in front before has the keyboard again.
    let giveWay: () -> Void

    static let none = Desktop(showInDock: { _ in }, comeToFront: {}, giveWay: {})

    static let system = Desktop(
        showInDock: { NSApplication.shared.setActivationPolicy($0 ? .regular : .accessory) },
        comeToFront: { NSApplication.shared.activate() },
        giveWay: { if NSApplication.shared.isActive { NSApplication.shared.hide(nil) } })
}
