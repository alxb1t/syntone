import AppKit
import SwiftUI
import SyntoneKit

/// The drawn picture of the track that plays, behind all else in the window: `docs/design/spec.md`, section 7.
/// `Scenery` has its rules, and `BackdropLayer` draws it.
struct Background: View {
    let player: Player

    @Environment(Hands.self) private var hands
    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    var body: some View {
        let track = player.track
        let category = player.library.categories.first { $0.name == track?.category }
        BackgroundPlace(
            state: Scenery.State(
                track: track?.id, hue: Double(category?.hue ?? 0), fade: player.fade,
                // Without a track nothing was paused.
                isPaused: track != nil && !player.isPlaying, isPickerOpen: hands.picker.isOpen,
                reducesMotion: reducesMotion),
            time: hands.time
        )
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

private struct BackgroundPlace: NSViewRepresentable {
    let state: Scenery.State
    let time: Time

    func makeNSView(context: Context) -> BackgroundView { BackgroundView(state, time: time) }

    func updateNSView(_ view: BackgroundView, context: Context) { view.show(state) }
}

/// It draws a frame when something else is to be shown, and then as often as `Scenery` says. While nobody can see
/// the window nothing moves.
final class BackgroundView: NSView {
    private(set) var state: Scenery.State
    private var scenery: Scenery
    private let time: Time
    private let picture = BackdropLayer()
    /// When the last frame was drawn.
    private var last: Duration?
    /// So many it has drawn. For tests.
    private(set) var frames = 0
    /// When it will draw the next one. Nil while nothing moves.
    private(set) var next: Duration?
    private var waiting: Task<Void, Never>?

    init(_ state: Scenery.State, time: Time) {
        var state = state
        state.isSeen = false
        (self.state, self.time) = (state, time)
        scenery = Scenery(state, at: time.now())
        super.init(frame: .zero)
        wantsLayer = true
    }

    override var isFlipped: Bool { true }

    /// The mouse is for what is in front of it.
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func makeBackingLayer() -> CALayer { picture }

    /// All of it is in the layer, and nothing is to be drawn into that.
    override var wantsUpdateLayer: Bool { true }

    override func updateLayer() {}

    required init?(coder: NSCoder) { nil }

    isolated deinit { waiting?.cancel() }

    func show(_ state: Scenery.State) {
        var state = state
        state.isSeen = window?.occlusionState.contains(.visible) ?? false
        guard state != self.state else { return }
        self.state = state
        scenery.show(state, at: time.now())
        goOn()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        let centre = NotificationCenter.default
        centre.removeObserver(self)
        if let window {
            centre.addObserver(
                self, selector: #selector(seeWhetherItIsSeen),
                name: NSWindow.didChangeOcclusionStateNotification, object: window)
        }
        seeWhetherItIsSeen()
    }

    @objc private func seeWhetherItIsSeen() { show(state) }

    override func setFrameSize(_ size: NSSize) {
        super.setFrameSize(size)
        draw()
    }

    /// Draws a frame when it is time for one, and waits for the next.
    private func goOn() {
        waiting?.cancel()
        if due.map({ time.now() >= $0 }) ?? true { draw() }
        next = due
        guard let next, let interval = scenery.interval else { return }
        waiting = Task { [weak self, time] in
            // A little later is no harm, and lets the Mac do more at once.
            await time.sleep(next, .seconds(interval / 5))
            if !Task.isCancelled { self?.goOn() }
        }
    }

    /// When the next frame is to be drawn. Nil when that is at once, or not until something changes.
    private var due: Duration? {
        guard let last, let interval = scenery.interval else { return nil }
        return last + .seconds(interval)
    }

    private func draw() {
        guard !bounds.isEmpty else { return }
        let now = time.now()
        picture.draw(scenery.frame(at: now))
        last = now
        frames += 1
    }
}
