import AppKit

extension NSMenu {
    /// Nobody sees it, for the app is in the menu bar alone. But macOS finds these two keys by it, while the window
    /// is open.
    public static func main() -> NSMenu {
        let keys = NSMenu()
        keys.addItem(
            withTitle: "Close", action: #selector(NSWindow.performClose), keyEquivalent: "w")
        keys.addItem(
            withTitle: "Quit Syntone", action: #selector(NSApplication.terminate),
            keyEquivalent: "q")
        let item = NSMenuItem()
        item.submenu = keys
        let menu = NSMenu()
        menu.addItem(item)
        return menu
    }
}
