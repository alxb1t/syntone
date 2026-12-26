import AppKit

extension NSMenu {
    /// What every app has in the menu bar, and no more: the player's keys are in no menu.
    public static func main() -> NSMenu {
        let hideOthers = item(
            "Hide Others", #selector(NSApplication.hideOtherApplications), "h", [.command, .option])
        return menu([
            menu(items: [
                item("About syntone", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
                .separator(),
                item("Hide syntone", #selector(NSApplication.hide), "h"),
                hideOthers,
                item("Show All", #selector(NSApplication.unhideAllApplications)),
                .separator(),
                item("Quit syntone", #selector(NSApplication.terminate), "q"),
            ]),
            menu(
                "Window",
                items: [
                    item("Close", #selector(NSWindow.performClose), "w"),
                    item("Minimize", #selector(NSWindow.performMiniaturize), "m"),
                ]),
        ])
    }

    private static func menu(_ title: String = "", items: [NSMenuItem]) -> NSMenuItem {
        let item = NSMenuItem()
        item.submenu = menu(items)
        item.submenu?.title = title
        return item
    }

    private static func menu(_ items: [NSMenuItem]) -> NSMenu {
        let menu = NSMenu()
        menu.items = items
        return menu
    }

    private static func item(
        _ title: String, _ action: Selector, _ key: String = "",
        _ modifiers: NSEvent.ModifierFlags = .command
    ) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.keyEquivalentModifierMask = modifiers
        return item
    }
}
