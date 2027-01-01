import AppKit
import SwiftUI
import SyntoneKit

struct VolumeControl: View {
    let player: Player

    @Environment(Hands.self) private var hands
    @State private var isFocused = false

    var body: some View {
        HStack(spacing: 10) {
            Icon(name: "speaker.wave.2", size: 11, weight: .semibold, width: 18)
                .foregroundStyle(Tokens.Colour.text2)
            Slider(volume: player.volume, isFocused: $isFocused, hands: hands) {
                player.setVolume($0)
            }
            .overlay {
                if isFocused && hands.isFocusShown { FocusRing(radius: Tokens.Space.s2, offset: 2) }
            }
        }
        .frame(height: 24)
    }
}

/// The slider of macOS in the colours of the design: SwiftUI's own cannot be drawn in others.
private struct Slider: NSViewRepresentable {
    let volume: Double
    @Binding var isFocused: Bool
    let hands: Hands
    let change: (Double) -> Void

    func makeNSView(context: Context) -> VolumeSlider {
        let slider = VolumeSlider(hands: hands)
        slider.cell?.setAccessibilityLabel("Volume")
        slider.setContentHuggingPriority(.defaultLow, for: .horizontal)
        return slider
    }

    func updateNSView(_ slider: VolumeSlider, context: Context) {
        if slider.doubleValue != volume { slider.doubleValue = volume }
        let edge = NSColor(Tokens.Colour.line2.shown(with: context.environment.colorSchemeContrast))
        if let cell = slider.cell as? VolumeSliderCell, cell.edge != edge {
            cell.edge = edge
            slider.needsDisplay = true
        }
        slider.onChange = change
        slider.onFocus = { isFocused = $0 }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView: VolumeSlider, context: Context)
        -> CGSize?
    {
        CGSize(width: proposal.width ?? 200, height: 16)
    }
}

private final class VolumeSlider: NSSlider {
    var onChange: (Double) -> Void = { _ in }
    var onFocus: (Bool) -> Void = { _ in }
    private let hands: Hands

    init(hands: Hands) {
        self.hands = hands
        super.init(frame: .zero)
        cell = VolumeSliderCell()
        (minValue, maxValue) = (0, 100)
        isContinuous = true
        focusRingType = .none
        target = self
        action = #selector(moved)
    }

    required init?(coder: NSCoder) { nil }

    @objc private func moved() { onChange(doubleValue) }

    /// Whatever is set for the keyboard in macOS, as with the buttons.
    override var acceptsFirstResponder: Bool { isEnabled }
    override var canBecomeKeyView: Bool { isEnabled && !isHiddenOrHasHiddenAncestor }

    override func becomeFirstResponder() -> Bool {
        let hasBecome = super.becomeFirstResponder()
        if hasBecome { onFocus(true) }
        return hasBecome
    }

    override func resignFirstResponder() -> Bool {
        let hasResigned = super.resignFirstResponder()
        if hasResigned { onFocus(false) }
        return hasResigned
    }

    /// The arrows are its own while it shows the focus. All else is the window's.
    override func keyDown(with event: NSEvent) {
        let step: Double? =
            switch event.specialKey {
            case .leftArrow, .downArrow: -1
            case .rightArrow, .upArrow: 1
            default: nil
            }
        guard hands.isFocusShown, let step else {
            nextResponder?.keyDown(with: event)
            return
        }
        doubleValue += step
        moved()
    }
}

private final class VolumeSliderCell: NSSliderCell {
    private static let thickness = 4.0
    private static let knob = 16.0
    /// Of the bar.
    var edge = NSColor(Tokens.Colour.line2.usual)

    override func barRect(flipped: Bool) -> NSRect {
        let bounds = controlView?.bounds ?? .zero
        return NSRect(
            x: bounds.minX, y: bounds.midY - Self.thickness / 2, width: bounds.width,
            height: Self.thickness)
    }

    override func knobRect(flipped: Bool) -> NSRect {
        let bounds = controlView?.bounds ?? .zero
        let share = (doubleValue - minValue) / (maxValue - minValue)
        return NSRect(
            x: bounds.minX + share * (bounds.width - Self.knob), y: bounds.midY - Self.knob / 2,
            width: Self.knob, height: Self.knob)
    }

    override func drawBar(inside bar: NSRect, flipped: Bool) {
        let radius = Self.thickness / 2
        edge.setFill()
        NSBezierPath(roundedRect: bar, xRadius: radius, yRadius: radius).fill()
        NSColor(Tokens.Colour.bg3).setFill()
        let inside = bar.insetBy(dx: 1, dy: 1)
        NSBezierPath(roundedRect: inside, xRadius: radius - 1, yRadius: radius - 1).fill()

        var filled = bar
        filled.size.width = knobRect(flipped: flipped).midX - bar.minX
        NSColor(Tokens.Colour.text2).setFill()
        NSBezierPath(roundedRect: filled, xRadius: radius, yRadius: radius).fill()
    }

    override func drawKnob(_ knob: NSRect) {
        NSColor(Tokens.Colour.text2).setFill()
        NSBezierPath(ovalIn: knobRect(flipped: false)).fill()
    }
}
