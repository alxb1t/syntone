import SwiftUI
import SyntoneKit

/// Stands in the place of the track when there is none.
struct NoTrack: View {
    let player: Player

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Space.s3) {
            if player.library.tracks.isEmpty {
                title("No tracks yet")
                Text("Tracks are made in the web app.")
                    .style(.control.with(line: 22, weight: 400))
                    .foregroundStyle(Tokens.Colour.text2)
            } else {
                title("Nothing in \(player.selection.label)")
                ForEach(player.instead, id: \.self, content: offer)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .frame(height: 168, alignment: .top)
    }

    private func title(_ text: String) -> some View {
        Text(text)
            .style(.title)
            .foregroundStyle(Tokens.Colour.text1)
            .lineLimit(1)
            .accessibilityAddTraits(.isHeader)
    }

    /// One press chooses it and plays it.
    private func offer(_ selection: Selection) -> some View {
        let count = inWords(player.library.count(of: selection))
        return Control(
            name: "\(selection.label), \(count)",
            look: Look(ink: Tokens.Colour.text1, radius: Tokens.Radius.r3)
        ) {
            player.choose(selection)
            player.play()
        } label: {
            HStack(spacing: Tokens.Space.s2) {
                Text(selection.label).style(.control)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(count).style(.label).fixedSize()
            }
            .lineLimit(1)
            .padding(.horizontal, Tokens.Space.s4)
            .frame(height: Tokens.Height.button)
        }
    }
}
