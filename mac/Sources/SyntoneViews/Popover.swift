import AppKit
import SwiftUI
import SyntoneKit

/// All that is under the item in the menu bar, as frame 06 has it, and under a line the ways to the window
/// and out of the app.
struct Popover: View {
    static let width = 320.0

    let player: Player
    let open: () -> Void
    let quit: () -> Void
    /// Called with the height that it needs, whenever that is another.
    let onHeight: (Double) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            about
            if player.track != nil, let told = Told(by: player) {
                Notice(told: told) { told.tracks.forEach(player.forgetNotSaved) }
            }
            HStack(spacing: Tokens.Space.s2) {
                PlayButton(player: player, size: Tokens.Height.button, icon: 16)
                SkipButton(
                    name: "Next", icon: "forward.end.fill", size: Tokens.Height.button, iconSize: 15
                ) { player.next() }
                Spacer()
                if let track = player.track {
                    Like(isOn: track.isLiked) { player.setLiked(!track.isLiked, of: track.id) }
                }
            }
            .disabled(player.track == nil)
            if player.track != nil { PulseControl(player: player, width: 36) }
            Tokens.Colour.line.frame(height: 1)
            HStack {
                word("Open Syntone", press: open)
                Spacer()
                word("Quit", press: quit)
            }
        }
        .padding(Tokens.Space.s4 + 1)
        .frame(width: Self.width)
        .fixedSize(horizontal: false, vertical: true)
        .onGeometryChange(for: Double.self) {
            $0.size.height
        } action: {
            onHeight($0)
        }
        .environment(\.ground, .panel)
        .frame(maxHeight: .infinity, alignment: .top)
        // Also under the arrow of the popover.
        .background { Self.ground.ignoresSafeArea() }
    }

    /// The design has it in this frame alone, and no name for it.
    private static let ground = Color(.sRGB, red: 43 / 255, green: 38 / 255, blue: 35 / 255)

    @ViewBuilder private var about: some View {
        if let track = player.track {
            about(track.name, "\(track.category) · \(track.mood)")
        } else if let refusal = player.refusal {
            about(refusal.message)
        } else if player.isLoaded, player.library.tracks.isEmpty {
            about("No tracks yet", "Tracks are made in the web app.")
        } else if player.isLoaded {
            about("Nothing in \(player.selection.label)", inWords(0))
        } else {
            about("syntone")
        }
    }

    private func about(_ title: String, _ more: String? = nil) -> some View {
        // The design has 2 between them, but SF Pro makes the first line 1 higher than its style says.
        VStack(alignment: .leading, spacing: 1) {
            Text(title)
                .style(.control)
                .foregroundStyle(Tokens.Colour.text1)
                .accessibilityAddTraits(.isHeader)
            if let more { Text(more).style(.label).foregroundStyle(Tokens.Colour.text2) }
        }
        .lineLimit(3)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func word(_ text: String, press: @escaping () -> Void) -> some View {
        let look = Look(fill: .clear, edge: Tokens.Colour.line2, radius: Tokens.Radius.r1)
        return Control(name: text, look: look, press: press) {
            Text(text).style(.label).padding(.horizontal, 10).frame(height: Tokens.Height.small)
        }
    }
}

/// `Popover` as AppKit takes it, with the keys of the player.
final class PopoverContent: NSView {
    private let player: Player
    private let hands: Hands
    private let close: () -> Void
    /// Called when it needs another height than its frame has.
    var onSize: (CGSize) -> Void = { _ in }

    /// `close` closes the popover.
    init(
        for player: Player, close: @escaping () -> Void, open: @escaping () -> Void,
        quit: @escaping () -> Void
    ) {
        (self.player, hands, self.close) = (player, Hands(for: player), close)
        super.init(frame: .zero)
        let popover = Popover(player: player, open: open, quit: quit) { [weak self] in
            self?.onSize(CGSize(width: Popover.width, height: $0))
        }
        let view = NSHostingView(rootView: popover.environment(hands))
        view.sizingOptions = .intrinsicContentSize
        view.autoresizingMask = [.width, .height]
        frame.size = view.fittingSize
        view.frame = bounds
        addSubview(view)
    }

    required init?(coder: NSCoder) { nil }

    /// Its window calls it with each event first. False when the event has done its part by that.
    func letThrough(_ event: NSEvent) -> Bool {
        guard let window else { return true }
        if event.type == .keyDown, event.keyCode == Key.escape {
            close()
            return false
        }
        return hands.letThrough(event, to: window)
    }

    override func keyDown(with event: NSEvent) {
        if !PlayerKey.take(event, for: player) { super.keyDown(with: event) }
    }
}
