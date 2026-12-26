import SwiftUI
import SyntoneKit

struct Transport: View {
    let player: Player

    var body: some View {
        HStack(spacing: 28) {
            skip("Previous", icon: "backward.end.fill", isAtItsEnd: !player.hasPrevious) {
                player.previous()
            }
            PlayButton(player: player, size: Tokens.Height.play, icon: 22)
            skip("Next", icon: "forward.end.fill") { player.next() }
        }
        .disabled(player.track == nil)
    }

    private func skip(
        _ name: String, icon: String, isAtItsEnd: Bool = false, press: @escaping () -> Void
    ) -> some View {
        SkipButton(
            name: name, icon: icon, size: Tokens.Height.skip, iconSize: 19, isAtItsEnd: isAtItsEnd,
            press: press)
    }
}

/// To the track before, or to the next one.
struct SkipButton: View {
    let name: String
    let icon: String
    let size: Double
    let iconSize: Double
    var isAtItsEnd = false
    let press: () -> Void

    var body: some View {
        let look = Look(fill: .clear, ink: Tokens.Colour.text1, edge: nil, radius: size / 2)
        Control(name: name, look: look, isAtItsEnd: isAtItsEnd, press: press) {
            Icon(name: icon, size: iconSize).frame(width: size, height: size)
        }
    }
}

/// Never in the accent. The name and the icon say what a press does.
struct PlayButton: View {
    let player: Player
    let size: Double
    /// The size of its icon.
    let icon: Double

    var body: some View {
        let light = Tokens.Colour.text1
        let look = Look(
            fill: light.opacity(0.12), fillHover: light.opacity(0.18),
            fillPressed: light.opacity(0.24), ink: light, edge: light.opacity(0.24),
            radius: size / 2)
        return Control(name: player.isPlaying ? "Pause" : "Play", look: look) {
            PlayerKey.playOrPause.act(on: player)
        } label: {
            Icon(name: player.isPlaying ? "pause.fill" : "play.fill", size: icon)
                // A triangle has its weight to the left of its middle.
                .offset(x: player.isPlaying ? 0 : icon / 15)
                .frame(width: size, height: size)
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
