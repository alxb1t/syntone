import SwiftUI
import SyntoneKit

/// All that the window shows, from the top to the bottom: `docs/design/spec.md`, section 5.1.
struct PlayerView: View {
    let player: Player

    @Environment(Hands.self) private var hands

    var body: some View {
        ZStack(alignment: .top) {
            Tokens.Colour.bg0  // the place of the drawn background
            VStack(spacing: 0) {
                Text("syntone")
                    .style(.wordmark)
                    .foregroundStyle(Tokens.Colour.text2)
                    .accessibilityAddTraits(.isHeader)
                    // On the line of the buttons of the window, which stand a little above the middle.
                    .frame(height: PlayerWindow.titleBar - 4)
                    .padding(.bottom, 4)
                if player.isLoaded { content }
                Spacer(minLength: 0)
            }
            .padding([.horizontal, .bottom], Tokens.Space.s5)
            if hands.picker.isOpen {
                PickerPanel(player: player, picker: hands.picker)
                    .padding(.top, PlayerWindow.titleBar + Tokens.Height.button + Tokens.Space.s2)
            }
        }
        .frame(width: PlayerWindow.size.width, height: PlayerWindow.size.height)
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
                    Notice(told: told) { told.tracks.forEach(player.forgetNotSaved) }
                }
                SessionClock(player: player).frame(maxHeight: .infinity)
            }
            .padding(.top, Tokens.Space.s2)
            .padding(.bottom, Tokens.Space.s2)
            .frame(maxWidth: .infinity)
            .stepsBack(from: hands.picker)
            if let track = player.track {
                TrackName(track: track, fade: player.fade).stepsBack(from: hands.picker)
                PulseControl(player: player).stepsBack(from: hands.picker).padding(.top, 18)
                Verdicts(track: track, player: player).stepsBack(from: hands.picker)
                    .padding(.top, Tokens.Space.s5)
                transport.padding(.top, Tokens.Space.s4)
            } else {
                NoTrack(player: player).stepsBack(from: hands.picker)
                transport.padding(.top, 28)
            }
            VolumeControl(player: player).stepsBack(from: hands.picker)
                .padding(.top, Tokens.Space.s4)
        }
    }

    private var transport: some View {
        // With 8 categories the picker would leave the half of it.
        let opacity = player.library.categories.count < 8 ? 0.45 : 0
        return Transport(player: player).stepsBack(from: hands.picker, to: opacity)
    }
}

extension View {
    /// While the picker is open the rest of the player is out of reach, and as frame 03 has it: only the
    /// transport can still be seen, in part.
    fileprivate func stepsBack(from picker: Picker, to opacity: Double = 0) -> some View {
        modifier(StepsBack(picker: picker, opacity: opacity))
    }
}

private struct StepsBack: ViewModifier {
    let picker: Picker
    let opacity: Double

    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    func body(content: Content) -> some View {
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

extension Tokens.TextStyle {
    static let wordmark = Tokens.TextStyle(
        size: 12, line: 16, weight: 500, tracking: 0.02, isMono: true)
}
