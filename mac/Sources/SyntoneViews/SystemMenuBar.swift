import AppKit

/// The menu bar of macOS. It says when the item is to show what is under it, and when not any more: at a
/// second click, for instance, or when the keyboard moves on to another item.
@MainActor
final class SystemMenuBar: NSObject, MenuBarPlace,
    @MainActor NSStatusItemExpandedInterfaceDelegate
{
    var content: () -> PopoverContent = { fatalError("nothing is under it yet") }
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private var popover: NSPopover?
    /// Of the clicks and the keys while the popover is open.
    private var monitors: [Any] = []

    override init() {
        super.init()
        item.button?.image = MenuBarIcon.image
        item.expandedInterfaceDelegate = self
    }

    /// macOS answers with `statusItemDidEndExpandedInterfaceSession`.
    func closePopover() { item.expandedInterfaceSession?.cancel() }

    func statusItem(
        _ item: NSStatusItem, didBegin session: NSStatusItemExpandedInterfaceSession
    ) {
        guard let button = item.button else { return session.cancel() }
        let content = content()
        let controller = NSViewController()
        controller.view = content
        let popover = NSPopover()
        // `watch` sees to it, also while another app is in front.
        popover.behavior = .applicationDefined
        popover.appearance = NSAppearance(named: .darkAqua)
        popover.hasFullSizeContent = true  // so the arrow has the colour of the rest
        popover.contentViewController = controller
        popover.contentSize = content.frame.size
        content.onSize = { [weak popover] in popover?.contentSize = $0 }
        self.popover = popover
        popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        // It gets the keys, and the app in front stays there.
        content.window?.makeKey()
        watch(content)
    }

    func statusItemDidEndExpandedInterfaceSession(_ item: NSStatusItem, animated: Bool) {
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        popover?.animates = animated
        popover?.close()
        popover = nil
    }

    /// A click anywhere else closes it. One on the item itself is for macOS.
    private func watch(_ content: PopoverContent) {
        let clicks: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        let own = NSEvent.addLocalMonitorForEvents(matching: clicks.union(.keyDown)) {
            [weak self, weak content] event in
            guard let self, let content else { return event }
            if event.window === content.window {
                return content.letThrough(event) ? event : nil
            }
            if event.type != .keyDown, event.window !== item.button?.window { closePopover() }
            return event
        }
        let others = NSEvent.addGlobalMonitorForEvents(matching: clicks) { [weak self] _ in
            guard let self, !isOnItem(NSEvent.mouseLocation) else { return }
            closePopover()
        }
        monitors = [own, others].compactMap(\.self)
    }

    private func isOnItem(_ place: CGPoint) -> Bool {
        guard let button = item.button, let window = button.window else { return false }
        return window.convertToScreen(button.convert(button.bounds, to: nil)).contains(place)
    }
}
