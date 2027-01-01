import SwiftUI
import SyntoneKit

/// The name and the chips of the current track. When another one comes they fade into its own, in `fade`
/// seconds, as the sound does. A third one takes the place of the first, which goes at once.
struct TrackName: View {
    let track: Track
    let pulse: PulseStrength
    let fade: Double
    /// For the mood of this track.
    let setPulse: (PulseStrength) -> Void

    @State private var names = Names()
    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            ForEach(names.shown) { name in
                Fading(comes: name.comes, leaves: name.leaves) {
                    NameAndChips(track: name.track, pulse: pulse, setPulse: setPulse)
                }
                .accessibilityHidden(name.leaves != nil)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // A long name grows into the free place above, and moves nothing.
        .frame(height: NameAndChips.height, alignment: .bottom)
        .onChange(of: track, initial: true) {
            names.show(track, fade: reducesMotion ? nil : fade)
        }
        .task(id: names.shown.last?.id) {
            guard let fade = names.shown.first?.leaves else { return }
            try? await Task.sleep(for: .seconds(fade))
            if !Task.isCancelled { names.letGo() }
        }
    }
}

/// The name that is there, and before it the one that leaves.
struct Names {
    struct Name: Identifiable, Equatable {
        let id: Int
        fileprivate(set) var track: Track
        /// So many seconds it takes to come. Nil when it is there at once.
        let comes: Double?
        /// And to leave, once it has to.
        fileprivate(set) var leaves: Double?
    }

    private(set) var shown: [Name] = []

    /// Without a fade it is a cut.
    mutating func show(_ track: Track, fade: Double?) {
        if let last = shown.last, last.track.id == track.id {
            shown[shown.count - 1].track = track
            return
        }
        let next = Name(
            id: (shown.last?.id ?? 0) + 1, track: track, comes: shown.isEmpty ? nil : fade)
        if var last = shown.last, let fade {
            last.leaves = fade
            shown = [last, next]
        } else {
            shown = [next]
        }
    }

    /// The one before has left.
    mutating func letGo() { shown.removeAll { $0.leaves != nil } }
}

/// Comes, and then leaves, each in so many seconds. The two are apart, as the fades of the sound are two
/// gains: what has to go before it was wholly there goes from what is seen of it.
struct Fading<Content: View>: View {
    let comes: Double?
    let leaves: Double?
    @ViewBuilder let content: Content

    @State private var hasCome = false

    var body: some View {
        content
            .opacity(hasCome || comes == nil ? 1 : 0)
            .animation(.linear(duration: comes ?? 0), value: hasCome)
            .opacity(leaves == nil ? 1 : 0)
            .animation(.linear(duration: leaves ?? 0), value: leaves == nil)
            .onAppear { hasCome = true }
    }
}

private struct NameAndChips: View {
    /// With a name of one line.
    static let height = Tokens.TextStyle.title.line + 10 + Tokens.Height.chip

    let track: Track
    let pulse: PulseStrength
    let setPulse: (PulseStrength) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(track.name)
                .style(.title)
                .foregroundStyle(Tokens.Colour.text1)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                // Beside its last line is the button of the track list.
                .padding(.trailing, Tokens.Height.small + Tokens.Space.s2)
            HStack(spacing: 6) {
                Chip(text: track.category)
                Chip(text: track.mood)
                PulseChip(pulse: pulse, mood: track.mood, set: setPulse)
            }
        }
    }
}

private struct Chip: View {
    let text: String

    var body: some View {
        ChipLabel(text: text)
            .foregroundStyle(Tokens.Colour.text2)
            .background { Glass(shape: Capsule(style: .circular)) }
            .overlay { Capsule(style: .circular).strokeBorder(Tokens.Colour.glassLine) }
    }
}

private struct ChipLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .style(.label)
            .lineLimit(1)
            .padding(.horizontal, 11)
            .frame(height: Tokens.Height.chip)
    }
}

/// How the track is played, for nothing else says it. The design has no other control for it, so this chip
/// is one: a click takes the next strength, and after the strongest comes Off; VoiceOver steps up and down;
/// the keys 1 to 4 set one. At rest it looks as the chips beside it.
private struct PulseChip: View {
    let pulse: PulseStrength
    let mood: String
    let set: (PulseStrength) -> Void

    @Environment(\.isOutOfReach) private var isOutOfReach

    var body: some View {
        Control(
            name: "Pulse", look: Look(radius: Tokens.Height.chip / 2), isPassedOverByTab: true
        ) {
            step(1, around: true)
        } label: {
            ChipLabel(text: "Pulse \(pulse.rawValue.lowercased())")
        }
        .fixedSize()
        .accessibilityValue(pulse.rawValue)
        .accessibilityAdjustableAction { direction in
            guard !isOutOfReach else { return }
            switch direction {
            case .increment: step(1)
            case .decrement: step(-1)
            @unknown default: break
            }
        }
        .help(
            "For all \(mood) tracks. A click takes the next strength, and the keys 1 to 4 set one.")
    }

    /// Up or down, and not beyond the ends but where it is to go around.
    private func step(_ by: Int, around: Bool = false) {
        let all = PulseStrength.allCases
        guard let at = all.firstIndex(of: pulse) else { return }
        let next = around ? (at + by) % all.count : at + by
        if all.indices.contains(next), next != at { set(all[next]) }
    }
}
