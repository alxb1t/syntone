import SwiftUI
import SyntoneKit

/// What is said of the track that plays. The two are as far apart as they can be, so that none is taken
/// for the other.
struct Verdicts: View {
    let track: Track
    let player: Player

    var body: some View {
        HStack {
            Like(isOn: track.isLiked) { player.setLiked(!track.isLiked, of: track.id) }
            Spacer()
            NotForMe(track: track.id) { player.notForMe(track.id) }
        }
    }
}

struct Like: View {
    let isOn: Bool
    let press: () -> Void

    @Environment(\.ground) private var ground

    var body: some View {
        let ink = isOn ? Tokens.Colour.accent : Tokens.Colour.text2
        let inkHover = isOn ? Tokens.Colour.accent : Tokens.Colour.text1
        Control(
            name: "Like",
            look: Look(
                fill: ground.fill(.clear), ink: ink, inkHover: inkHover, edge: ground.edge,
                radius: Tokens.Height.button / 2),
            press: press
        ) {
            Icon(name: isOn ? "heart.fill" : "heart", size: 14, weight: .medium)
                .frame(width: Tokens.Height.button, height: Tokens.Height.button)
        }
        .accessibilityAddTraits(isOn ? [.isToggle, .isSelected] : .isToggle)
    }
}

/// It asks before it does it. Esc, a click anywhere else, another track and the picker call the question
/// off.
private struct NotForMe: View {
    /// The `id` of the track that it would remove.
    let track: String
    let remove: () -> Void

    @Environment(Hands.self) private var hands

    var body: some View {
        let isAsking = hands.question.isAsking(for: track)
        var look = Look(radius: Tokens.Height.button / 2)
        if isAsking {
            let wash = Tokens.Colour.danger.opacity(0.14)
            (look.fill, look.fillHover, look.edge) = (wash, wash, Tokens.Colour.danger)
            (look.ink, look.inkHover) = (Tokens.Colour.danger, Tokens.Colour.danger)
        }
        // One and the same button in both steps, so that it keeps the focus.
        return Control(name: isAsking ? "Remove?" : "Not for me", look: look) {
            if hands.press(for: track) { remove() }
        } label: {
            HStack(spacing: Tokens.Space.s2) {
                Icon(name: "xmark.circle", size: 16.5, weight: .medium, width: 20)
                if isAsking { Text("Remove?").style(.bodySmall.with(weight: 600)).fixedSize() }
            }
            .padding(.leading, 12)
            .padding(.trailing, isAsking ? 16 : 12)
            .frame(height: Tokens.Height.button)
        }
        .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .global)
        } action: {
            hands.questionPlace = $0
        }
        .onChange(of: track) { hands.question.callOff() }
        .onChange(of: hands.picker.isOpen) { hands.question.callOff() }
    }
}
