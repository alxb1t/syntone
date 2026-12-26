import SwiftUI
import SyntoneKit

/// How strong the music pulses, in four steps of which one is always on.
struct PulseControl: View {
    let player: Player
    /// Of its word.
    var width = 40.0

    @Environment(\.ground) private var ground

    var body: some View {
        HStack(spacing: Tokens.Space.s3) {
            Text("Pulse")
                .style(.label)
                .foregroundStyle(Tokens.Colour.text2)
                .frame(width: width, alignment: .leading)
                .accessibilityHidden(true)
            HStack(spacing: 2) {
                ForEach(PulseStrength.allCases, id: \.self) { step($0) }
            }
            .padding(3)
            .frame(height: Tokens.Height.field)
            // The edge too, for the ring of the focus goes over it.
            .background { shape.strokeBorder(ground.edge) }
            .background { Panel(shape: shape) }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Pulse")
        }
    }

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: Tokens.Radius.r2, style: .circular)
    }

    private func step(_ strength: PulseStrength) -> some View {
        let isOn = player.pulse == strength
        var look = Look(fill: .clear, edge: nil, radius: Tokens.Radius.r1, ringOffset: 1)
        if isOn {
            (look.fill, look.fillHover) = (Tokens.Colour.accentWash, Tokens.Colour.accentWash)
            (look.ink, look.inkHover) = (Tokens.Colour.accent, Tokens.Colour.accent)
        }
        return Control(name: strength.rawValue, look: look) {
            player.setPulse(strength)
        } label: {
            Text(strength.rawValue)
                .style(.label.with(weight: isOn ? 600 : 500))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityAddTraits(isOn ? [.isToggle, .isSelected] : .isToggle)
    }
}
