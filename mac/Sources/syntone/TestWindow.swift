import SwiftUI
import SyntoneKit

/// A plain window to listen in, until the real screens are there.
struct TestWindow: View {
    let player: Player

    var body: some View {
        VStack(spacing: 16) {
            if let refusal = player.refusal { Text(refusal.message) }
            // What was read before plays on when the library cannot be used any more.
            if player.track != nil || !player.library.tracks.isEmpty {
                selection
                if let track = player.track {
                    name(of: track)
                    verdicts(on: track)
                } else {
                    nothing
                }
                transport
                if player.isBroken { Text("None of these tracks can be played.") }
                Text("\(player.clock) this sitting").monospacedDigit()
                Picker("Pulse", selection: pulse) {
                    ForEach(PulseStrength.allCases, id: \.self) { Text($0.rawValue) }
                }
                .pickerStyle(.segmented)
                Slider(value: volume, in: 0...100) { Text("Volume") }
            } else if player.isLoaded, player.refusal == nil {
                Text("No tracks yet. They are made in the web app.")
            }
            if let notSaved = player.notSaved {
                Text("Not saved. \(notSaved.message)")
            }
            ForEach(player.tracksNotSaved) { track in
                HStack {
                    Text("\(track.name) was not saved. \(track.why.message)")
                    Button("OK") { player.forgetNotSaved(of: track.id) }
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

    private func verdicts(on track: Track) -> some View {
        HStack {
            Button("Like", systemImage: track.isLiked ? "heart.fill" : "heart") {
                player.setLiked(!track.isLiked, of: track.id)
            }
            .accessibilityAddTraits(track.isLiked ? .isSelected : [])
            Spacer()
            NotForMe(track: track.id) { player.notForMe(track.id) }
        }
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
