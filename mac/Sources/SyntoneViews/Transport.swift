import SwiftUI
import SyntoneKit

struct Transport: View {
    let player: Player

    var body: some View {
        HStack(spacing: 28) {
            skip("Previous", icon: "backward.end.fill", isAtItsEnd: !player.hasPrevious) {
                player.previous()
            }
            play
            skip("Next", icon: "forward.end.fill") { player.next() }
        }
        .disabled(player.track == nil)
    }

    private func skip(
        _ name: String, icon: String, isAtItsEnd: Bool = false, press: @escaping () -> Void
    ) -> some View {
        let look = Look(
            fill: .clear, ink: Tokens.Colour.text1, edge: nil, radius: Tokens.Height.skip / 2)
        return Control(name: name, look: look, isAtItsEnd: isAtItsEnd, press: press) {
            Icon(name: icon, size: 19).frame(width: Tokens.Height.skip, height: Tokens.Height.skip)
        }
    }

    /// Never in the accent. The name and the icon say what a press does.
    private var play: some View {
        let light = Tokens.Colour.text1
        let look = Look(
            fill: light.opacity(0.12), fillHover: light.opacity(0.18),
            fillPressed: light.opacity(0.24), ink: light, edge: light.opacity(0.24),
            radius: Tokens.Height.play / 2)
        return Control(name: player.isPlaying ? "Pause" : "Play", look: look) {
            PlayerKey.playOrPause.act(on: player)
        } label: {
            Icon(name: player.isPlaying ? "pause.fill" : "play.fill", size: 22)
                // A triangle has its weight to the left of its middle.
                .offset(x: player.isPlaying ? 0 : 1.5)
                .frame(width: Tokens.Height.play, height: Tokens.Height.play)
        }
    }
}

/// An SF Symbol, that stands in the middle of a place `width` wide.
struct Icon: View {
    let name: String
    let size: Double
    var weight = Font.Weight.regular
    var width: CGFloat? = nil

    var body: some View {
        Image(systemName: name)
            .font(.system(size: size, weight: weight))
            .frame(width: width)
            .accessibilityHidden(true)
    }
}
