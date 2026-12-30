import SwiftUI
import SyntoneKit

/// All that the window shows, from the top to the bottom: `docs/design/spec.md`, section 5.1.
struct PlayerView: View {
    let player: Player

    @Environment(Hands.self) private var hands

    var body: some View {
        ZStack(alignment: .top) {
            Background(player: player)
            VStack(spacing: 0) {
                if player.isLoaded { content }
                Spacer(minLength: 0)
                HStack(spacing: Tokens.Space.s4) {
                    if player.isLoaded { VolumeControl(player: player) } else { Spacer() }
                    QuitButton()
                }
                .frame(height: 24)
                .stepsBack()
                .padding(.top, Tokens.Space.s4)
            }
            .padding(Tokens.Space.s5)
            if hands.picker.isOpen {
                PickerPanel(player: player, picker: hands.picker)
                    .padding(.top, Tokens.Space.s5 + Tokens.Height.button + Tokens.Space.s2)
            }
        }
        .frame(width: PlayerWindow.size.width, height: PlayerWindow.size.height)
        .overlay {
            RoundedRectangle(cornerRadius: PlayerWindow.radius, style: .continuous)
                .strokeBorder(Tokens.Colour.glassLine)
                .allowsHitTesting(false)
        }
        .onChange(of: player.library.tracks.isEmpty) { hands.picker.close() }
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
            SelectionControl(player: player, picker: hands.picker)
            VStack(spacing: Tokens.Space.s2) {
                if let told = Told(by: player) {
                    Notice(told: told, player: player)
                }
                SessionClock(player: player).frame(maxHeight: .infinity)
            }
            .padding(.vertical, Tokens.Space.s2)
            .frame(maxWidth: .infinity)
            .stepsBack()
            if let track = player.track {
                TrackName(track: track, pulse: player.pulse, fade: player.fade).stepsBack()
                Verdicts(track: track, player: player).stepsBack()
                    .padding(.top, Tokens.Space.s5)
                transport.padding(.top, Tokens.Space.s4)
            } else {
                NoTrack(player: player).stepsBack()
                transport.padding(.top, 28)
            }
        }
    }

    private var transport: some View {
        // With 8 categories the picker would leave the half of it.
        let opacity = player.library.categories.count < 8 ? 0.45 : 0
        return Transport(player: player).stepsBack(to: opacity)
    }
}

extension View {
    /// While the picker is open the rest of the player is out of reach: only the
    /// transport can still be seen, in part.
    fileprivate func stepsBack(to opacity: Double = 0) -> some View {
        modifier(StepsBack(opacity: opacity))
    }
}

private struct StepsBack: ViewModifier {
    let opacity: Double

    @Environment(Hands.self) private var hands
    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    func body(content: Content) -> some View {
        let picker = hands.picker
        content
            .animation(Fade.ofState(cuts: reducesMotion)) {
                $0.opacity(picker.isOpen ? opacity : 1)
            }
            .environment(\.isOutOfReach, picker.isOpen)
            .allowsHitTesting(!picker.isOpen)
            // With `false` it would show VoiceOver again what is hidden in it for good.
            .accessibilityHidden(true, isEnabled: picker.isOpen)
    }
}

/// Small and last of all, for it ends the music too.
private struct QuitButton: View {
    @Environment(Hands.self) private var hands

    var body: some View {
        let size = Tokens.Height.small
        Control(name: "Quit Syntone", look: Look(fill: .clear, edge: nil, radius: size / 2)) {
            hands.quit()
        } label: {
            Icon(name: "power", size: 13, weight: .medium).frame(width: size, height: size)
        }
        .help("Quit Syntone")
    }
}
