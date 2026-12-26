import SwiftUI
import SyntoneKit

/// A plain window to listen in, until the real screens are there.
struct TestWindow: View {
    let player: Player

    var body: some View {
        VStack(spacing: 16) {
            if let refusal = player.refusal {
                Text(refusal.message)
            } else if player.isLoaded {
                if player.track == nil, player.library.tracks.isEmpty {
                    Text("No tracks yet. They are made in the web app.")
                } else {
                    selection
                    if let track = player.track { name(of: track) } else { nothing }
                    transport
                    if player.isBroken { Text("None of these tracks can be played.") }
                    Text("\(player.clock) this sitting").monospacedDigit()
                    Picker("Pulse", selection: pulse) {
                        ForEach(PulseStrength.allCases, id: \.self) { Text($0.rawValue) }
                    }
                    .pickerStyle(.segmented)
                    Slider(value: volume, in: 0...100) { Text("Volume") }
                }
                if let notSaved = player.notSaved {
                    Text("Not saved. \(notSaved.message)")
                }
            }
        }
        .multilineTextAlignment(.center)
        .padding(32)
        .frame(width: 400)
        .frame(minHeight: 180)
    }

    /// As in the picker of the web app, what has no track cannot be chosen.
    private var selection: some View {
        Menu(counted(player.selection)) {
            ForEach(player.library.selections, id: \.self) { selection in
                Button(counted(selection)) { player.choose(selection) }
                    .disabled(player.library.count(of: selection) == 0)
            }
        }
    }

    private func counted(_ selection: Selection) -> String {
        "\(selection.label) (\(player.library.count(of: selection)))"
    }

    @ViewBuilder private func name(of track: Track) -> some View {
        Text(track.name).font(.title2)
        Text("\(track.category) · \(track.mood)").foregroundStyle(.secondary)
    }

    @ViewBuilder private var nothing: some View {
        Text("Nothing in \(player.selection.label)").font(.title2)
        ForEach(player.instead, id: \.self) { selection in
            Button(counted(selection)) {
                player.choose(selection)
                player.play()
            }
        }
    }

    private var transport: some View {
        HStack {
            Button("Previous", systemImage: "backward.fill") { player.previous() }
                .disabled(!player.hasPrevious)
            Button(
                player.isPlaying ? "Pause" : "Play",
                systemImage: player.isPlaying ? "pause.fill" : "play.fill"
            ) {
                if player.isPlaying { player.pause() } else { player.play() }
            }
            .keyboardShortcut(.space, modifiers: [])
            Button("Next", systemImage: "forward.fill") { player.next() }
        }
        .disabled(player.track == nil)
    }

    private var pulse: Binding<PulseStrength> {
        Binding(get: { player.pulse }, set: { player.setPulse($0) })
    }

    private var volume: Binding<Double> {
        Binding(get: { player.volume }, set: { player.setVolume($0) })
    }
}
