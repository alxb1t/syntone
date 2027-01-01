import Observation
import SwiftUI
import SyntoneKit

/// The tracks of what is played, to start one of them: `docs/design/spec.md`, section 5.7. It is one of the
/// operator's hands, as the picker is: while it is open it has its keys and each click before all else in
/// the window.
@MainActor @Observable final class TrackList {
    private(set) var isOpen = false
    /// Where the keyboard is: the `id` of a track, and the row that it had then.
    private var at = (track: "", row: 0)
    /// Where it is, from the top left corner of the window.
    @ObservationIgnored var place = CGRect.null
    private let player: Player

    init(for player: Player) { self.player = player }

    /// Those of the selection, the newest first, as the library has them now.
    var tracks: [Track] { player.library.tracks.filter(player.selection.contains) }

    /// The track at which the keyboard is. When that one has gone, it is the one in its row.
    var focus: String? {
        let tracks = tracks
        if tracks.contains(where: { $0.id == at.track }) { return at.track }
        return tracks.isEmpty ? nil : tracks[min(at.row, tracks.count - 1)].id
    }

    /// It opens at the track that plays. Without a track to list it stays closed.
    func openOrClose() {
        let tracks = tracks
        guard !isOpen, !tracks.isEmpty else { return close() }
        let row = tracks.firstIndex { $0.id == player.track?.id } ?? 0
        (at, isOpen) = ((tracks[row].id, row), true)
    }

    func close() { isOpen = false }

    /// It plays at once, from its start. The one that plays already goes on where it is.
    func choose(_ track: String) {
        guard tracks.contains(where: { $0.id == track }) else { return }
        if track == player.track?.id { player.play() } else { player.play(track) }
        close()
    }

    /// False when the key is none of its own: the arrows to the left and to the right are the player's.
    func press(_ key: OverlayKey) -> Bool {
        let tracks = tracks
        let row = tracks.firstIndex { $0.id == focus } ?? 0
        var next = row
        switch key {
        case .move(.up): next = max(row - 1, 0)
        case .move(.down): next = min(row + 1, tracks.count - 1)
        case .move: return false
        // After the last comes the first.
        case .next(let isBackwards):
            next = (row + (isBackwards ? -1 : 1) + tracks.count) % max(tracks.count, 1)
        case .choose: if let focus { choose(focus) }
        case .close: close()
        }
        if tracks.indices.contains(next) { at = (tracks[next].id, next) }
        return true
    }
}

/// Beside the name of the track: it opens the list. Dimmed while the selection has no track, when the last
/// one of another still plays.
struct TrackListButton: View {
    @Environment(Hands.self) private var hands
    @FocusState private var isFocused: Bool

    var body: some View {
        let list = hands.trackList
        let size = Tokens.Height.small
        Control(
            name: "Show tracks", look: Look(fill: .clear, edge: nil, radius: size / 2),
            isAtItsEnd: list.tracks.isEmpty
        ) {
            hands.openOrCloseTrackList()
        } label: {
            Icon(name: "list.bullet", size: 13, weight: .medium).frame(width: size, height: size)
        }
        .help("Tracks (T)")
        .focused($isFocused)
        // The focus was in the list, which goes.
        .onChange(of: list.isOpen) { if !list.isOpen { isFocused = true } }
    }
}

struct TrackListPanel: View {
    let player: Player
    let list: TrackList

    @FocusState private var focus: String?

    /// From one row to the next.
    private static let pitch = Row.height + Tokens.Space.s1
    private static let heading = Tokens.Height.button
    /// So many rows at most leave the transport in view.
    static let aboveTransport = 8

    var body: some View {
        let tracks = list.tracks
        let rows = Self.pitch * Double(tracks.count) + 3 * Tokens.Space.s1
        VStack(spacing: 0) {
            heading
            Rectangle().fill(Tokens.Colour.line).frame(height: 1)
            ScrollViewReader { scroll in
                ScrollView {
                    // Only the rows in view are made: a library may have hundreds. Each one reaches as far
                    // as the ring of its focus, so that this is in view with it.
                    LazyVStack(spacing: -Tokens.Space.s1) {
                        ForEach(tracks) { track in
                            row(of: track).padding(.vertical, Tokens.Space.s1)
                                // The keyboard was there before the row was.
                                .onAppear { if track.id == list.focus { focus = track.id } }
                        }
                    }
                    .padding(.horizontal, Tokens.Space.s2)
                    .padding(.vertical, Tokens.Space.s1)
                }
                // With a mouse macOS would take the width of a bar from the rows.
                .scrollIndicators(.never)
                .frame(height: min(rows, Self.most - Self.heading - 2))
                // The edge of the panel, which would lie over the ring of the row above it.
                .padding(.bottom, 1)
                .onAppear { list.focus.map { scroll.scrollTo($0, anchor: .center) } }
                .onChange(of: list.focus) { list.focus.map { scroll.scrollTo($0) } }
            }
        }
        .frame(width: PlayerWindow.size.width - 2 * Tokens.Space.s4)
        .background { shape.fill(PickerPanel.ground) }
        .clipShape(shape)
        .overlay { shape.strokeBorder(Tokens.Colour.line) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Tracks")
        .accessibilityAction(.escape) { list.close() }
        .onPlace { list.place = $0 }
        .onChange(of: list.focus, initial: true) { focus = list.focus }
    }

    /// As high as the window lets it be.
    private static let most = PlayerWindow.size.height - 2 * Tokens.Space.s4

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: Tokens.Radius.r4, style: .circular)
    }

    /// What is listed, in the words of the selection control, and the button that closes it.
    private var heading: some View {
        HStack(spacing: Tokens.Space.s2) {
            Text("Tracks · \(player.selection.label)")
                .style(.control)
                .foregroundStyle(Tokens.Colour.text1)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            let size = Tokens.Height.small
            Control(name: "Close", look: Look(fill: .clear, edge: nil, radius: size / 2)) {
                list.close()
            } label: {
                Icon(name: "xmark", size: 11, weight: .semibold).frame(width: size, height: size)
            }
        }
        .padding(.leading, Tokens.Space.s4)
        .padding(.trailing, Tokens.Space.s2)
        .frame(height: Self.heading)
    }

    private func row(of track: Track) -> some View {
        let isCurrent = track.id == player.track?.id
        let look = Look(
            fill: .clear, ink: isCurrent ? Tokens.Colour.accent : Tokens.Colour.text1,
            inkHover: isCurrent ? Tokens.Colour.accent : Tokens.Colour.text1, edge: nil,
            radius: Tokens.Radius.r2)
        return Control(name: track.name, look: look) {
            list.choose(track.id)
        } label: {
            Row(track: track, mark: isCurrent ? (player.isPlaying ? .plays : .paused) : nil)
        }
        .accessibilityValue(Row.words(of: track, isCurrent ? player.isPlaying : nil))
        .focused($focus, equals: track.id)
    }
}

/// What a row shows of its track: whether it plays now, its name, that it is new, its length, and its like.
private struct Row: View {
    static let height = 40.0

    enum Mark: String {
        case plays = "play.fill"
        case paused = "pause.fill"
    }

    let track: Track
    /// Nil for all but the current one.
    let mark: Mark?

    var body: some View {
        HStack(spacing: Tokens.Space.s2) {
            // Each has its place, with a mark and a heart or without, so that the names stand under each
            // other, and the lengths.
            Color.clear.frame(width: Tokens.Space.s4)
                .overlay { if let mark { Icon(name: mark.rawValue, size: 10) } }
            Text(track.name)
                .style(.body.with(weight: mark == nil ? 400 : 600))
                .lineLimit(1)
            if track.isNew { NewTag() }
            Spacer(minLength: 0)
            Text(track.clock)
                .style(.bodySmall)
                .foregroundStyle(Tokens.Colour.text2)
                .fixedSize()
            Color.clear.frame(width: Tokens.Space.s4)
                .overlay {
                    if track.isLiked { Icon(name: "heart.fill", size: 11, weight: .medium) }
                }
                .foregroundStyle(Tokens.Colour.accent)
        }
        .padding(.leading, Tokens.Space.s2)
        // The heart stands under the middle of the button that closes the list.
        .padding(.trailing, 6)
        .frame(height: Self.height)
    }

    /// For VoiceOver, after the name. `isPlaying` is nil for all but the current one.
    static func words(of track: Track, _ isPlaying: Bool?) -> String {
        let words = [
            isPlaying.map { $0 ? "plays now" : "paused" }, track.isNew ? "new" : nil, track.clock,
            track.isLiked ? "liked" : nil,
        ]
        return words.compactMap(\.self).joined(separator: ", ")
    }
}

/// Nothing was said of the track yet: the tag of the web app's Library.
private struct NewTag: View {
    var body: some View {
        Text("NEW")
            .style(.label.with(size: 11, line: 14, weight: 600, tracking: 0.04))
            .foregroundStyle(Tokens.Colour.onAccent)
            .padding(.horizontal, Tokens.Space.s2)
            .frame(height: 20)
            .background(Tokens.Colour.accent, in: Capsule(style: .circular))
            .fixedSize()
    }
}
