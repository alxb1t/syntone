import Foundation

/// The drawn background as time goes by: `docs/design/spec.md`, sections 7.6 and 7.7. It tells which
/// pictures there are at a moment, how far each has moved, how much of it is seen, and in which light.
/// The web app has the same rules in `web/src/background/Background.tsx`.
public struct Scenery: Sendable {
    /// What it is to show.
    public struct State: Equatable, Sendable {
        /// The `id` of the track. Without one there are only the rings.
        public var track: String?
        /// That of its category.
        public var hue: Double
        public var isPaused: Bool
        public var isPickerOpen: Bool
        public var reducesMotion: Bool
        /// Whether anybody can see it. What changes while nobody does is there at once.
        public var isSeen: Bool

        public init(
            track: String?, hue: Double, isPaused: Bool = false,
            isPickerOpen: Bool = false, reducesMotion: Bool = false, isSeen: Bool = true
        ) {
            (self.track, self.hue) = (track, hue)
            (self.isPaused, self.isPickerOpen) = (isPaused, isPickerOpen)
            (self.reducesMotion, self.isSeen) = (reducesMotion, isSeen)
        }

        fileprivate var cuts: Bool { reducesMotion || !isSeen }
    }

    /// All that is seen at one moment.
    public struct Frame: Equatable, Sendable {
        /// The later ones lie over the ones before.
        public let pictures: [Picture]
        public let light: Light
        /// How much of the ground lies over all of it, from 0 to 1.
        public let scrim: Double
    }

    public struct Picture: Equatable, Sendable {
        public let id: Int
        public let track: String?
        public let hue: Double
        /// So long it has moved. Nil with Reduce Motion.
        public let seconds: Double?
        public let opacity: Double
    }

    /// The filters `saturate` and `brightness` of CSS, in this order.
    public struct Light: Equatable, Sendable {
        public let saturation, brightness: Double

        static let full = Light(saturation: 1, brightness: 1)

        /// Red, green and blue in it. It may be given the colours of the parts of a picture in the place of
        /// those of the whole, for it keeps sums and shares.
        public func on(_ colour: SIMD3<Double>) -> SIMD3<Double> {
            let grey = (colour * [0.213, 0.715, 0.072]).sum()
            return (grey + (colour - grey) * saturation) * brightness
        }
    }

    /// The seconds from one frame to the next, at least, while something fades: 10 frames a second.
    static let whileItFades = 0.1
    /// And while the fields only drift. The fastest of them moves by 1.4 points in a second, and no colour
    /// changes by one of its 255 values from one frame to the next, so nobody sees a step. But for each frame
    /// the window server draws the window again, with all the glass in it.
    static let whileItDrifts = 0.5
    /// The seconds in which the picture of a track comes over the one before, however that track came: also
    /// after a press, where the sound and the name take one.
    static let fadeOfTrack = 4.0
    /// The seconds in which pause and the picker change it, as all states in the window change. The track
    /// list counts as the picker here.
    static let fadeOfState = 1.2
    /// So much of the ground lies over all of it.
    static let scrim = 0.4
    static let scrimUnderPicker = 0.68
    /// How many pictures there may be at once. After more changes than that, the picture of the last
    /// track comes when the first of the fades is over.
    private static let most = 3

    private struct Shown {
        let id: Int
        let track: String?
        var hue: Double
        /// When it began to come, and in how many seconds it does.
        let start: Duration
        let fade: Double
        /// What `moved` was then.
        let moved: Double

        func opacity(at now: Duration) -> Double {
            fade > 0 ? min((now - start) / .seconds(fade), 1) : 1
        }
    }

    private var state: State
    private var shown: [Shown] = []
    /// From 0 to 1, as is the one below.
    private var pause: Passage
    private var picker: Passage
    /// The seconds in which it has moved so far.
    private var moved = 0.0
    private var now: Duration

    public init(_ state: State, at now: Duration) {
        (self.state, self.now) = (state, now)
        pause = Passage(to: state.isPaused ? 1 : 0)
        picker = Passage(to: state.isPickerOpen ? 1 : 0)
        shown = [picture(fade: 0)]
    }

    public mutating func show(_ state: State, at now: Duration) {
        pass(to: now)
        self.state = state
        pause.go(to: state.isPaused ? 1 : 0, at: now, cuts: state.cuts)
        picker.go(to: state.isPickerOpen ? 1 : 0, at: now, cuts: state.cuts)
        follow()
    }

    public mutating func frame(at now: Duration) -> Frame {
        pass(to: now)
        let (pause, picker) = (pause.share(at: now), picker.share(at: now))
        return Frame(
            pictures: shown.map {
                Picture(
                    id: $0.id, track: $0.track, hue: $0.hue,
                    seconds: state.reducesMotion ? nil : moved - $0.moved,
                    opacity: $0.opacity(at: now))
            },
            light: Light(saturation: 1 - 0.75 * pause, brightness: 1 - 0.3 * pause),
            scrim: Self.scrim * (1 - picker) + Self.scrimUnderPicker * picker)
    }

    /// The seconds from the last frame to the next one. Nil when all stays as it is until something else is
    /// to be shown.
    public var interval: Double? {
        guard state.isSeen else { return nil }
        let isFading = shown.count > 1 || !pause.isOver(at: now) || !picker.isOver(at: now)
        return isFading ? Self.whileItFades : isMoving ? Self.whileItDrifts : nil
    }

    private var isMoving: Bool {
        state.isSeen && !state.isPaused && !state.reducesMotion
            && shown.contains { $0.track != nil }
    }

    private mutating func pass(to now: Duration) {
        if isMoving { moved += (now - self.now) / .seconds(1) }
        self.now = now
        // One that is wholly there hides those under it.
        if let top = shown.lastIndex(where: { $0.opacity(at: now) >= 1 }) {
            shown.removeSubrange(..<top)
        }
        follow()
    }

    private mutating func follow() {
        guard let last = shown.last else { return }
        let isOther = last.track != state.track
        if state.cuts, isOther || shown.count > 1 {
            shown = [picture(fade: 0)]
        } else if !isOther {
            shown[shown.count - 1].hue = state.hue
        } else if shown.count < Self.most {
            shown.append(picture(fade: Self.fadeOfTrack))
        }
    }

    private func picture(fade: Double) -> Shown {
        Shown(
            id: (shown.last?.id ?? 0) + 1, track: state.track, hue: state.hue, start: now,
            fade: fade, moved: moved)
    }
}

/// The way from one state to the other and back.
private struct Passage: Sendable {
    private var from: Double
    private var to: Double
    /// Nil when it is there.
    private var start: Duration?

    init(to share: Double) { (from, to) = (share, share) }

    /// It turns back from where it is.
    mutating func go(to share: Double, at now: Duration, cuts: Bool) {
        if cuts {
            self = Passage(to: share)
        } else if share != to {
            (from, to, start) = (self.share(at: now), share, now)
        }
    }

    func share(at now: Duration) -> Double {
        guard let start, !isOver(at: now) else { return to }
        return from + (to - from) * easeInOut((now - start) / .seconds(Scenery.fadeOfState))
    }

    func isOver(at now: Duration) -> Bool {
        start.map { now - $0 >= .seconds(Scenery.fadeOfState) } ?? true
    }
}
