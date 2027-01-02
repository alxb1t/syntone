import SwiftUI
import SyntoneKit

/// Stands in the place of the track when there is none, with what else to play. In an empty library there
/// is nothing else, and a folder without a library is no empty one: it is named.
struct NoTrack: View {
    let player: Player

    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    var body: some View {
        let isEmpty = player.library.tracks.isEmpty
        Fading(comes: reducesMotion ? nil : Tokens.Motion.fadeState, leaves: nil) {
            VStack(alignment: .leading, spacing: Tokens.Space.s3) {
                if isEmpty, let refusal = player.refusal {
                    Text(refusal.message)
                        .style(.control.with(line: 22, weight: 400))
                        .foregroundStyle(Tokens.Colour.text1)
                        .fixedSize(horizontal: false, vertical: true)
                } else if isEmpty {
                    title("No tracks yet")
                    Text("Tracks are made in the web app.")
                        .style(.control.with(line: 22, weight: 400))
                        .foregroundStyle(Tokens.Colour.text2)
                } else {
                    title("Nothing in \(player.selection.label)")
                    Text("Nearest with tracks")
                        .style(.label.with(line: 14.5))
                        .foregroundStyle(Tokens.Colour.text2)
                    ForEach(player.instead, id: \.self) {
                        offer($0, isNearest: $0 == player.instead.first)
                    }
                }
            }
            .frame(maxWidth: .infinity, minHeight: isEmpty ? 112 : nil, alignment: .topLeading)
        }
    }

    private func title(_ text: String) -> some View {
        Text(text)
            .style(.title)
            .foregroundStyle(Tokens.Colour.text1)
            .lineLimit(3)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    /// One press chooses it and plays it.
    private func offer(_ selection: Selection, isNearest: Bool) -> some View {
        let count = inWords(player.library.count(of: selection))
        return Control(
            name: "\(selection.label), \(count)", look: isNearest ? .primary : .secondary
        ) {
            player.choose(selection)
            player.play()
        } label: {
            HStack(spacing: Tokens.Space.s2) {
                Icon(name: "play.fill", size: 10, width: 16).offset(x: 0.5)
                Text(selection.label).style(.control)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(count)
                    .style(.label.with(weight: isNearest ? 600 : 500))
                    .foregroundStyle(isNearest ? Tokens.Colour.onAccent : Tokens.Colour.text2)
                    .fixedSize()
            }
            .lineLimit(1)
            .padding(.horizontal, Tokens.Space.s4 + (isNearest ? 0 : 1))
            .frame(height: Tokens.Height.button)
        }
    }
}

extension Look {
    /// Of the one thing to do. There is one on a screen at most.
    fileprivate static let primary = Look(
        fill: Tokens.Colour.accent, fillHover: Tokens.Colour.accentHi,
        fillPressed: Tokens.Colour.accentLo, ink: Tokens.Colour.onAccent,
        inkHover: Tokens.Colour.onAccent, edge: nil, radius: Tokens.Radius.r3)

    fileprivate static let secondary = Look(
        fill: Tokens.Colour.bg2, ink: Tokens.Colour.text1, edge: Tokens.Colour.line2,
        radius: Tokens.Radius.r3)
}
