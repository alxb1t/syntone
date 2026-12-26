import SwiftUI
import SyntoneKit

/// All that the window shows, from the top to the bottom: `docs/design/spec.md`, section 5.1.
struct PlayerView: View {
    let player: Player

    var body: some View {
        ZStack {
            Tokens.Colour.bg0  // the place of the drawn background
            VStack(spacing: 0) {
                Text("syntone")
                    .style(.wordmark)
                    .foregroundStyle(Tokens.Colour.text2)
                    .accessibilityAddTraits(.isHeader)
                    .frame(height: Tokens.Height.button)
                if player.isLoaded { content }
                Spacer(minLength: 0)
            }
            .padding([.horizontal, .bottom], Tokens.Space.s5)
        }
        .frame(width: PlayerWindow.size.width, height: PlayerWindow.size.height)
    }

    @ViewBuilder private var content: some View {
        // What was read before plays on when the library cannot be used any more.
        if let refusal = player.refusal, player.track == nil, player.library.tracks.isEmpty {
            Text(refusal.message)
                .style(.body)
                .foregroundStyle(Tokens.Colour.text2)
                .multilineTextAlignment(.center)
                .frame(maxHeight: .infinity)
        } else {
            SelectionControl(player: player)
            VStack(spacing: Tokens.Space.s2) {
                if let told = Told(by: player) {
                    Notice(told: told) { told.tracks.forEach(player.forgetNotSaved) }
                }
                SessionClock(player: player).frame(maxHeight: .infinity)
            }
            .padding(.top, Tokens.Space.s2)
            .padding(.bottom, Tokens.Space.s2)
            .frame(maxWidth: .infinity)
            if let track = player.track {
                TrackName(track: track, fade: player.fade)
                PulseControl(player: player).padding(.top, 18)
                Verdicts(track: track, player: player).padding(.top, Tokens.Space.s5)
                Transport(player: player).padding(.top, Tokens.Space.s4)
            } else {
                NoTrack(player: player)
                Transport(player: player).padding(.top, 28)
            }
            VolumeControl(player: player).padding(.top, Tokens.Space.s4)
        }
    }
}

extension Tokens.TextStyle {
    static let wordmark = Tokens.TextStyle(
        size: 12, line: 16, weight: 500, tracking: 0.02, isMono: true)
}
