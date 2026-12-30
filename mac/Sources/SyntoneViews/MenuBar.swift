import AppKit

/// The app's place in the menu bar, for as long as it runs, and the window under it.
@MainActor protocol MenuBarPlace: AnyObject {
    /// Shows the window, or leaves it open.
    func open()
    func close()
}

/// Where the window stands under its item, as macOS has its own there.
enum UnderTheItem {
    /// To the menu bar, and to the edges of the screen.
    static let gap = 6.0

    /// Its lower left corner. `item` and `screen`, which is without the menu bar, are as macOS counts: from below.
    static func origin(of size: CGSize, under item: CGRect, on screen: CGRect) -> CGPoint {
        let furthest = screen.maxX - gap - size.width
        return CGPoint(
            x: max(screen.minX + gap, min(furthest, (item.midX - size.width / 2).rounded())),
            y: min(item.minY, screen.maxY) - gap - size.height)
    }
}

/// That of a trial, which has no item. Its window is one that nobody sees.
final class NoMenuBar: MenuBarPlace {
    private let window: PlayerWindow

    init(for window: PlayerWindow) {
        self.window = window
        window.onDone = { [weak self] in self?.close() }
    }

    func open() { window.orderFrontRegardless() }
    func close() { window.close() }
}
