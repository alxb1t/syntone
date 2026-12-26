import AppKit
import SwiftUI
import SyntoneKit

/// The one window of the app: 400 × 700 points, always dark. Its views are `PlayerView`.
public class PlayerWindow: NSWindow {
    static let size = CGSize(width: 400, height: 700)
    static let titleBar = Tokens.Height.button

    private let player: Player
    private let hands: Hands

    public convenience init(for player: Player) {
        self.init(for: player, hands: Hands(for: player))
    }

    /// Whatever macOS says of Reduce Motion, for a measurement.
    package convenience init(for player: Player, reducesMotion: Bool) {
        self.init(for: player, hands: Hands(for: player), reducesMotion: reducesMotion)
    }

    init(for player: Player, hands: Hands, reducesMotion: Bool? = nil) {
        (self.player, self.hands) = (player, hands)
        super.init(
            contentRect: CGRect(origin: .zero, size: Self.size),
            styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        isReleasedWhenClosed = false
        collectionBehavior = .fullScreenNone
        appearance = NSAppearance(named: .darkAqua)
        backgroundColor = NSColor(Tokens.Colour.bg0)

        // The name is drawn by the view, but macOS has it too: for the Window menu and for VoiceOver.
        title = "syntone"
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        // An empty one, for the buttons of the window stand as high as the design has them only beside it.
        let toolbar = NSToolbar()
        toolbar.allowsUserCustomization = false
        toolbar.allowsDisplayModeCustomization = false
        self.toolbar = toolbar
        toolbarStyle = .unifiedCompact

        let view = PlayerView(player: player).environment(hands)
            .transformEnvironment(\._accessibilityReduceMotion) { $0 = reducesMotion ?? $0 }
        let content = NSHostingView(rootView: view)
        content.sizingOptions = []
        content.safeAreaRegions = []
        contentView = content
        // The toolbar has made it higher.
        setContentSize(Self.size)
        center()
    }

    public override func sendEvent(_ event: NSEvent) {
        let place = contentView?.convert(event.locationInWindow, from: nil) ?? .zero
        hands.see(event, at: place)
        if hands.isForPicker(event, at: place) { return }
        if event.type == .keyDown, isTab(event) {
            let isOnControl = firstResponder !== self
            guard hands.moveFocus(from: isOnControl) else { return }
        }
        super.sendEvent(event)
    }

    private func isTab(_ event: NSEvent) -> Bool {
        event.specialKey == .tab || event.specialKey == .backTab
    }

    /// A key that no control has taken for itself is the player's, wherever the focus is. macOS beeps for
    /// one that means nothing, but not again and again while it is held down.
    public override func keyDown(with event: NSEvent) {
        if let key = PlayerKey(event) {
            if !event.isARepeat { key.act(on: player) }
        } else if !event.isARepeat || isTab(event) {
            super.keyDown(with: event)
        }
    }

    /// Esc comes here once it has called off what there was. By itself macOS would beep.
    public override func cancelOperation(_ sender: Any?) {}
}
