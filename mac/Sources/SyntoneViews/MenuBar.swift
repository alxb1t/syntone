import AppKit
import SyntoneKit

/// The app in the menu bar, for as long as it runs: its item there, and under it the popover.
@MainActor public final class MenuBar {
    private let place: any MenuBarPlace

    /// `open` brings the window, and `quit` ends the app.
    public convenience init(
        for player: Player, open: @escaping () -> Void, quit: @escaping () -> Void
    ) {
        self.init(for: player, in: SystemMenuBar(), open: open, quit: quit)
    }

    init(
        for player: Player, in place: any MenuBarPlace, open: @escaping () -> Void,
        quit: @escaping () -> Void
    ) {
        self.place = place
        // A popover that has closed is not drawn any more, for the next one is made anew.
        place.content = { [weak place] in
            let close = { place?.closePopover() ?? () }
            let closing = { (act: @escaping () -> Void) in
                {
                    close()
                    act()
                }
            }
            return PopoverContent(
                for: player, close: close, open: closing(open), quit: closing(quit))
        }
    }
}

/// The place of the item in the menu bar. A test has one of its own.
@MainActor protocol MenuBarPlace: AnyObject {
    /// Gives what a press of the item is to show.
    var content: () -> PopoverContent { get set }
    func closePopover()
}
