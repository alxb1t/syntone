import AppKit
import SwiftUI
import SyntoneKit

/// All that is seen of the app, under its item in the menu bar: 400 × 600 points, always dark. Its views are
/// `PlayerView`. It has the keys while it is open, and the app in front stays in front.
public class PlayerWindow: NSPanel {
    static let size = CGSize(width: 400, height: 600)
    /// Of its corners.
    static let radius = 20.0

    /// Called when the operator is done with it: by Esc, or by Cmd-W.
    var onDone: () -> Void = {}
    private let player: Player
    private let hands: Hands

    public convenience init(for player: Player) {
        self.init(for: player, hands: Hands(for: player))
    }

    /// Whatever macOS says of Reduce Motion, for a measurement.
    package convenience init(for player: Player, reducesMotion: Bool) {
        self.init(for: player, hands: Hands(for: player), reducesMotion: reducesMotion)
    }

    /// Nil is what macOS says of that setting.
    init(
        for player: Player, hands: Hands, reducesMotion: Bool? = nil,
        increasesContrast: Bool? = nil
    ) {
        (self.player, self.hands) = (player, hands)
        super.init(
            contentRect: CGRect(origin: .zero, size: Self.size),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        isMovable = false
        level = .popUpMenu
        // On the space where the item was clicked, also beside an app that fills the screen.
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        animationBehavior = .utilityWindow
        appearance = NSAppearance(named: .darkAqua)
        // What is outside its round corners.
        (isOpaque, backgroundColor, hasShadow) = (false, .clear, true)
        title = "Syntone"  // for VoiceOver

        let view = PlayerView(player: player).environment(hands)
            .transformEnvironment(\._accessibilityReduceMotion) { $0 = reducesMotion ?? $0 }
            .transformEnvironment(\._colorSchemeContrast) {
                $0 = increasesContrast.map { $0 ? .increased : .standard } ?? $0
            }
        let content = NSHostingView(rootView: view)
        content.sizingOptions = []
        content.safeAreaRegions = []
        content.wantsLayer = true
        content.layer?.cornerRadius = Self.radius
        content.layer?.cornerCurve = .continuous
        content.layer?.masksToBounds = true
        contentView = content
    }

    /// Without a title bar macOS would give it no keys.
    public override var canBecomeKey: Bool { true }

    /// It opens again as it was, but for what waited for an answer, and with the focus nowhere.
    public override func close() {
        hands.letGo()
        super.close()
    }

    public override func sendEvent(_ event: NSEvent) {
        if hands.letThrough(event, to: self) { super.sendEvent(event) }
    }

    /// A key that no control has taken for itself is the player's, wherever the focus is. macOS beeps for
    /// one that means nothing, but not again and again while it is held down.
    public override func keyDown(with event: NSEvent) {
        if !PlayerKey.take(event, for: player, with: hands) { super.keyDown(with: event) }
    }

    /// Esc comes here when there was nothing for it to call off.
    public override func cancelOperation(_ sender: Any?) { onDone() }

    /// Cmd-W. By itself macOS closes only what has a red button.
    public override func performClose(_ sender: Any?) { onDone() }

    public override func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(performClose) || super.validateMenuItem(item)
    }
}
