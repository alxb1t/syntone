import SwiftUI
import SyntoneKit

/// What went wrong with the music, in one text: `docs/design/spec.md`, section 4.1, has the sentences and their
/// order. The web app has the same in `web/src/player/told.ts`.
struct Told: Equatable {
    let text: String
    /// Something in it stays until it was seen.
    let isForOK: Bool

    /// Nil when all is well.
    @MainActor init?(by player: Player) {
        var words: [String] = []
        /// The reason is told once.
        var reasons: Set<String> = []
        func add(_ what: String?, _ why: LibraryRefusal?) {
            words.append(contentsOf: [what].compactMap(\.self))
            if let why = why?.message, reasons.insert(why).inserted { words.append(why) }
        }
        let silent = player.isBroken ? [] : player.cannotPlay
        if player.isBroken { words.append("None of these tracks can be played.") }
        if !silent.isEmpty {
            words.append("\(Self.withOthers(silent.map(\.name))) cannot be played.")
        }
        // Without a track it stands in the place of that.
        if let refusal = player.refusal {
            if player.hasNothing { reasons.insert(refusal.message) } else { add(nil, refusal) }
        }
        if let why = player.notSaved { add("The last choice was not saved.", why) }
        let unsaved = player.tracksNotSaved
        if let first = unsaved.first {
            let verb = unsaved.count > 1 ? "were" : "was"
            add("\(Self.withOthers(unsaved.map(\.name))) \(verb) not saved.", first.why)
        }
        if words.isEmpty { return nil }
        text = words.joined(separator: " ")
        isForOK = !silent.isEmpty || player.notSaved != nil || !unsaved.isEmpty
    }

    /// Several tracks by the name of the first.
    private static func withOthers(_ names: [String]) -> String {
        switch names.count {
        case 1: names[0]
        case 2: "\(names[0]) and another track"
        default: "\(names[0]) and \(names.count - 1) other tracks"
        }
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
            if told.isForOK { WordButton(word: "OK") { player.noticeSeen() } }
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
