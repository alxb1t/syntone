import SwiftUI
import SyntoneKit

/// A plain window to listen in, until the real screens are there.
struct TestWindow: View {
    let player: Player

    var body: some View {
        VStack(spacing: 16) {
            if let refusal = player.refusal {
                Text(refusal.message)
            } else if let track = player.track {
                Text(track.name).font(.title2)
                Text("\(track.category) · \(track.mood)").foregroundStyle(.secondary)
                Button(
                    player.isPlaying ? "Pause" : "Play",
                    systemImage: player.isPlaying ? "pause.fill" : "play.fill"
                ) {
                    if player.isPlaying { player.pause() } else { player.play() }
                }
                .keyboardShortcut(.space, modifiers: [])
                if player.isBroken { Text("This track cannot be played.") }
                Picker("Pulse", selection: pulse) {
                    ForEach(PulseStrength.allCases, id: \.self) { Text($0.rawValue) }
                }
                .pickerStyle(.segmented)
                Slider(value: volume, in: 0...100) { Text("Volume") }
                if let notSaved = player.notSaved {
                    Text("Not saved. \(notSaved.message)")
                }
            } else if player.isLoaded {
                Text("No tracks yet. They are made in the web app.")
            }
        }
        .multilineTextAlignment(.center)
        .padding(32)
        .frame(width: 400)
        .frame(minHeight: 180)
    }

    private var pulse: Binding<PulseStrength> {
        Binding(get: { player.pulse }, set: { player.setPulse($0) })
    }

    private var volume: Binding<Double> {
        Binding(get: { player.volume }, set: { player.setVolume($0) })
    }
}
