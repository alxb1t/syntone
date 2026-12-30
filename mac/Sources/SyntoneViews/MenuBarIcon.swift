import AppKit

/// The app in the menu bar: three bars, as in its icon, and as high as the items of macOS beside it. macOS gives
/// them the colour that the menu bar needs.
enum MenuBarIcon {
    static let size = CGSize(width: 17, height: 18)
    /// Each edge is on a whole point, so it is sharp on any screen.
    static let bars = [
        CGRect(x: 2, y: 4, width: 3, height: 10), CGRect(x: 7, y: 1, width: 3, height: 16),
        CGRect(x: 12, y: 4, width: 3, height: 10),
    ]

    @MainActor static let image: NSImage = {
        let image = NSImage(size: size, flipped: true) { _ in
            NSColor.black.setFill()
            for bar in bars { NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill() }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Syntone"
        return image
    }()
}
