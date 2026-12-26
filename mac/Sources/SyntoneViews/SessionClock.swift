import SwiftUI
import SyntoneKit

/// By itself, so that each second draws nothing else.
struct SessionClock: View {
    let player: Player

    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    var body: some View {
        // In an empty library nothing was paused.
        let isPaused = !player.isPlaying && !player.library.tracks.isEmpty
        let caption = isPaused ? "paused" : "this sitting"
        VStack(spacing: 6) {
            Text(player.clock)
                .style(player.played < 36_000 ? .clock : .longClock)
                .lineLimit(1)
                .foregroundStyle(player.isPlaying ? Tokens.Colour.text1 : Tokens.Colour.text2)
                .frame(height: Tokens.TextStyle.clock.line)
            Text(caption)
                .style(.label.with(tracking: 0.04))
                .foregroundStyle(Tokens.Colour.text2)
                .contentTransition(.opacity)
        }
        .animation(Fade.ofState(cuts: reducesMotion), value: player.isPlaying)
        .accessibilityRepresentation {
            Text("Session clock \(player.clock), \(caption)")
                .accessibilityAddTraits(.updatesFrequently)
        }
    }
}

extension Tokens.TextStyle {
    /// From 10 hours on.
    static let longClock = clock.with(size: 76)
}

/// The only motion but for the drawn background. With Reduce Motion there is none, and all of it cuts.
enum Fade {
    /// Of play, pause and other changes of state.
    static func ofState(cuts: Bool) -> Animation? {
        cuts ? nil : .easeInOut(duration: Tokens.Motion.fadeState)
    }
}
