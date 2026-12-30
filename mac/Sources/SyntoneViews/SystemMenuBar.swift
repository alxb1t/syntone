import AppKit

/// The menu bar of macOS. It says when the item is to show what is under it, and when not any more: at a
/// second click, for instance, or when the keyboard moves on to another item.
@MainActor
final class SystemMenuBar: NSObject, MenuBarPlace,
    @MainActor NSStatusItemExpandedInterfaceDelegate
{
    private let window: PlayerWindow
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    /// Of the clicks while the window is open.
    private var monitors: [Any] = []

    init(for window: PlayerWindow) {
        self.window = window
        super.init()
        item.button?.image = MenuBarIcon.image
        item.expandedInterfaceDelegate = self
        window.onDone = { [weak self] in self?.close() }
    }

    /// Without a click on the item: the app was started. macOS may still be about to give the item its place.
    func open() {
        Task {
            for _ in 0..<20 where itemPlace == nil { try? await Task.sleep(for: .milliseconds(50)) }
            show()
        }
    }

    /// macOS answers with `statusItemDidEndExpandedInterfaceSession`, when it was opened by a click.
    func close() {
        if let session = item.expandedInterfaceSession { session.cancel() } else { hide() }
    }

    func statusItem(
        _ item: NSStatusItem, didBegin session: NSStatusItemExpandedInterfaceSession
    ) {
        // It was opened without a click, so for macOS this is the first one.
        if window.isVisible { session.cancel() } else { show() }
    }

    func statusItemDidEndExpandedInterfaceSession(_ item: NSStatusItem, animated: Bool) { hide() }

    private func show() {
        if !window.isVisible {
            guard let screen = item.button?.window?.screen ?? .main else { return }
            // Where there is no room for the item, the window is in the corner where it would be.
            let corner = CGRect(
                x: screen.frame.maxX, y: screen.visibleFrame.maxY, width: 0, height: 0)
            window.setFrameOrigin(
                UnderTheItem.origin(
                    of: window.frame.size, under: itemPlace ?? corner, on: screen.visibleFrame))
            watch()
        }
        // It gets the keys, and the app in front stays there.
        window.makeKeyAndOrderFront(nil)
    }

    private func hide() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        window.close()
    }

    /// A click anywhere else closes it. One on the item itself is for macOS.
    private func watch() {
        let own = NSEvent.addLocalMonitorForEvents(matching: .clicks) { [weak self] event in
            if let self, event.window !== window, event.window !== item.button?.window { close() }
            return event
        }
        let others = NSEvent.addGlobalMonitorForEvents(matching: .clicks) { [weak self] _ in
            guard let self, itemPlace?.contains(NSEvent.mouseLocation) != true else { return }
            close()
        }
        monitors = [own, others].compactMap(\.self)
    }

    /// On the screen. Nil as long as it is not in the menu bar there.
    private var itemPlace: CGRect? {
        guard let button = item.button, let window = button.window, let screen = window.screen
        else { return nil }
        let place = window.convertToScreen(button.convert(button.bounds, to: nil))
        return place.minY >= screen.visibleFrame.maxY - 1 && screen.frame.contains(place)
            ? place : nil
    }
}
