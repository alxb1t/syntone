import SwiftUI
import SyntoneKit

/// What went wrong while there is something to play, in one text: a library that cannot be used any more,
/// tracks that cannot be played, a change that was not saved. No frame of the design has it.
struct Told: Equatable {
    let text: String
    /// The tracks it tells of, which stay told until the operator has seen it.
    var tracks: [String] = []

    /// Nil when all is well.
    @MainActor init?(by player: Player) {
        var words: [String] = []
        /// The reason is told once.
        var reasons: Set<String> = []
        func add(_ what: String?, _ why: LibraryRefusal?) {
            words.append(contentsOf: [what].compactMap(\.self))
            if let why = why?.message, reasons.insert(why).inserted { words.append(why) }
        }
        if player.isBroken { words.append("None of these tracks can be played.") }
        // Without a track it stands in the place of that.
        if let refusal = player.refusal {
            if player.hasNothing { reasons.insert(refusal.message) } else { add(nil, refusal) }
        }
        if let why = player.notSaved { add("The last choice was not saved.", why) }
        if let first = player.tracksNotSaved.first {
            let others = player.tracksNotSaved.count - 1
            let what =
                switch others {
                case 0: "\(first.name) was not saved."
                case 1: "\(first.name) and another track were not saved."
                default: "\(first.name) and \(others) other tracks were not saved."
                }
            add(what, first.why)
        }
        if words.isEmpty { return nil }
        text = words.joined(separator: " ")
        tracks = player.tracksNotSaved.map(\.id)
    }
}

extension Player {
    /// Neither a track nor one that could be: what stands in its place says why.
    var hasNothing: Bool { track == nil && library.tracks.isEmpty }
}

struct Notice: View {
    let told: Told
    let player: Player

    var body: some View {
        HStack(spacing: Tokens.Space.s3) {
            Text(told.text)
                .style(.body)
                .foregroundStyle(Tokens.Colour.text1)
                .lineLimit(5)
                .frame(maxWidth: .infinity, alignment: .leading)
            if !told.tracks.isEmpty {
                WordButton(word: "OK") { told.tracks.forEach(player.forgetNotSaved) }
            }
        }
        .padding(.horizontal, Tokens.Space.s3)
        .padding(.vertical, 10)
        .background { Glass(shape: shape) }
        .overlay { shape.strokeBorder(Tokens.Colour.glassLine) }
        // VoiceOver says it by itself, wherever it is.
        .onChange(of: told.text, initial: true) {
            AccessibilityNotification.Announcement(told.text).post()
        }
    }

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: Tokens.Radius.r3, style: .circular)
    }
}
