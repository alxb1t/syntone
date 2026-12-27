import AppKit

/// The app in the menu bar: the three bars of the small icon, `docs/design/icon/icon-small.svg`. macOS gives
/// them the colour that the menu bar needs.
enum MenuBarIcon {
    /// Of 16 × 16 points, as in the drawing: so each edge is on a whole pixel, on any screen.
    static let bars = [
        CGRect(x: 4, y: 5, width: 2, height: 6), CGRect(x: 7, y: 3, width: 2, height: 10),
        CGRect(x: 10, y: 5, width: 2, height: 6),
    ]

    @MainActor static let image: NSImage = {
        let image = NSImage(size: CGSize(width: 16, height: 16), flipped: true) { _ in
            NSColor.black.setFill()
            for bar in bars { NSBezierPath(roundedRect: bar, xRadius: 1, yRadius: 1).fill() }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "syntone"
        return image
    }()
}
