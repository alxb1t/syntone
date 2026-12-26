import SwiftUI

/// The colours and the shape of a control. The rules for hover, press and the like are of `ControlStyle`.
struct Look {
    /// Nil is glass, on which the controls stand on the drawn background.
    var fill: Color? = nil
    var fillHover = Tokens.Colour.bg3
    var fillPressed: Color? = nil
    var ink = Tokens.Colour.text2
    var inkHover = Tokens.Colour.text1
    var edge: Color? = Tokens.Colour.glassLine
    /// Of its corners.
    let radius: Double
    /// From its edge to the ring of the focus.
    var ringOffset = 2.0
    /// While it cannot be pressed.
    var opacityOff = 0.4

    /// One colour for all of it but the edge, that the mouse does not change: it is on, or it asks.
    mutating func colour(_ ink: Color, on wash: Color) {
        (fill, fillHover) = (wash, wash)
        (self.ink, inkHover) = (ink, ink)
    }
}

/// A button of the design, in its states: `docs/design/spec.md`, section 4. The label gives it its size.
///
/// Tab reaches it whatever is set for the keyboard in macOS, which by itself passes over buttons.
struct Control<Label: View>: View {
    /// For VoiceOver.
    let name: String
    let look: Look
    /// Dimmed as when it is disabled, but it keeps the focus: a press may have led to where there is
    /// nothing more for it to do.
    var isAtItsEnd = false
    let press: () -> Void
    @ViewBuilder let label: Label

    @Environment(Hands.self) private var hands
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.isOutOfReach) private var isOutOfReach
    @FocusState private var isFocused: Bool

    private var showsFocus: Bool { isFocused && hands.isFocusShown }

    var body: some View {
        Button(action: act) { label }
            .buttonStyle(ControlStyle(look: look, isAtItsEnd: isAtItsEnd, showsFocus: showsFocus))
            .accessibilityLabel(name)
            .disabled(isAtItsEnd)
            .focusable(false)
            .focusable(isEnabled && !isOutOfReach && (!isAtItsEnd || showsFocus))
            .focused($isFocused)
            .focusEffectDisabled()
            .onKeyPress(keys: [.space, .return], phases: .down) { _ in
                guard showsFocus else { return .ignored }
                act()
                return .handled
            }
    }

    private func act() { if !isAtItsEnd && !isOutOfReach { press() } }
}

extension EnvironmentValues {
    /// Whether something lies over it that is to be done with first. It looks as ever, and does nothing.
    @Entry var isOutOfReach = false
}

extension View {
    /// For VoiceOver: a control that is on or off.
    func isToggle(on isOn: Bool) -> some View {
        accessibilityAddTraits(isOn ? [.isToggle, .isSelected] : .isToggle)
    }

    /// Tells where it is, from the top left corner of the window, and each time that this changes.
    func onPlace(_ tell: @escaping (CGRect) -> Void) -> some View {
        onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }, action: tell)
    }
}

/// A small one that is a word alone.
struct WordButton: View {
    let word: String
    let press: () -> Void

    @Environment(\.ground) private var ground

    var body: some View {
        let look = Look(
            fill: ground.fill(.clear), edge: ground.edge, radius: Tokens.Radius.r1)
        Control(name: word, look: look, press: press) {
            Text(word).style(.label).padding(.horizontal, 10).frame(height: Tokens.Height.small)
        }
    }
}

private struct ControlStyle: ButtonStyle {
    let look: Look
    let isAtItsEnd: Bool
    let showsFocus: Bool

    func makeBody(configuration: Configuration) -> some View {
        ControlFace(style: self, isPressed: configuration.isPressed, label: configuration.label)
    }
}

private struct ControlFace<Label: View>: View {
    let style: ControlStyle
    let isPressed: Bool
    let label: Label

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.isOutOfReach) private var isOutOfReach
    @State private var isUnderMouse = false

    var body: some View {
        let look = style.look
        let isOff = !isEnabled || style.isAtItsEnd
        let isHovered = !isOff && !isOutOfReach && (isUnderMouse || isPressed)
        let shape = RoundedRectangle(cornerRadius: look.radius, style: .circular)
        label
            .foregroundStyle(isHovered ? look.inkHover : look.ink)
            .background {
                if isHovered {
                    shape.fill(isPressed ? look.fillPressed ?? look.fillHover : look.fillHover)
                } else if let fill = look.fill {
                    shape.fill(fill)
                } else {
                    Glass(shape: shape)
                }
            }
            .overlay { if let edge = look.edge { shape.strokeBorder(edge) } }
            .opacity(isOff ? look.opacityOff : 1)
            .overlay {
                if style.showsFocus { FocusRing(radius: look.radius, offset: look.ringOffset) }
            }
            .contentShape(shape)
            .scaleEffect(isPressed && !isOff ? 0.96 : 1)
            .onHover { isUnderMouse = $0 }
    }
}

/// 2 points of accent around a control.
struct FocusRing: View {
    let radius: Double
    let offset: Double

    var body: some View {
        RoundedRectangle(cornerRadius: radius + offset + 2, style: .circular)
            .strokeBorder(Tokens.Colour.accent, lineWidth: 2)
            .padding(-offset - 2)
            .allowsHitTesting(false)
    }
}

/// What the controls stand on, on the drawn background.
struct Glass<S: Shape>: View {
    let shape: S

    var body: some View {
        shape.fill(Tokens.Colour.glass)
            // As it is, also while another app is in front.
            .background(.ultraThinMaterial.materialActiveAppearance(.active), in: shape)
    }
}

/// What the controls lie on. On the drawn background they are of glass, and on a plain panel, as that of
/// the menu bar, they have an edge that can be seen there.
enum Ground {
    case drawn, panel

    /// Nil is glass.
    func fill(_ colour: Color) -> Color? { self == .drawn ? nil : colour }

    var edge: Color { self == .drawn ? Tokens.Colour.glassLine : Tokens.Colour.line2 }
}

extension EnvironmentValues {
    @Entry var ground = Ground.drawn
}

/// What holds several controls, or a text.
struct Panel<S: Shape>: View {
    let shape: S

    @Environment(\.ground) private var ground

    var body: some View {
        switch ground {
        case .drawn: Glass(shape: shape)
        case .panel: shape.fill(Tokens.Colour.bg1)
        }
    }
}
