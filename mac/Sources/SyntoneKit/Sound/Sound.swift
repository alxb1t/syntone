import Synchronization

/// The next seconds of a track in memory, a ring: one thread writes into it what it reads from the
/// disk, and the audio thread plays out of it. Neither ever waits for the other.
///
/// `written` belongs to the thread that writes and `played` to the audio thread. Each tells the
/// other by it which part of the ring is its own, so no sample is written while it is read.
struct Sound: ~Copyable {
    /// In frames, as all here: 5.5 seconds. A power of two.
    static let capacity = 1 << 18

    /// Frames a second.
    static let rate = 48_000.0

    private let left = UnsafeMutablePointer<Float>.allocate(capacity: capacity)
    private let right = UnsafeMutablePointer<Float>.allocate(capacity: capacity)
    /// Counted from the start of the track.
    let written = Atomic(0)
    /// Counted from the start of the track. It stands still while the player is paused.
    let played = Atomic(0)
    /// Where the track ends, once that is known.
    private let end = Atomic(Int.max)
    /// Only the audio thread touches it.
    private let pulse = UnsafeMutablePointer<Pulse>.allocate(capacity: 1)

    /// What each sample is multiplied by, besides its pulse.
    private let gain: Double

    /// `beats` are those of the track, in seconds.
    init(beats: [Double], gain: Double) {
        self.gain = gain
        pulse.initialize(to: Pulse(beats: beats))
    }

    deinit {
        pulse.deinitialize(count: 1)
        pulse.deallocate()
        left.deallocate()
        right.deallocate()
    }

    // MARK: For the thread that writes

    var isWhole: Bool { end.load(ordering: .relaxed) != .max }

    /// How much more it takes.
    var space: Int {
        Self.capacity - written.load(ordering: .relaxed) + played.load(ordering: .acquiring)
    }

    /// At most `space`.
    func write(_ channels: UnsafePointer<UnsafeMutablePointer<Float>>, _ frames: Int) {
        let from = written.load(ordering: .relaxed)
        let place = from % Self.capacity
        let first = min(frames, Self.capacity - place)
        for (ring, samples) in [(left, channels[0]), (right, channels[1])] {
            (ring + place).update(from: samples, count: first)
            ring.update(from: samples + first, count: frames - first)
        }
        written.store(from + frames, ordering: .releasing)
    }

    /// All of the track is written.
    func finish() {
        end.store(written.load(ordering: .relaxed), ordering: .releasing)
    }

    // MARK: For the audio thread

    var isOver: Bool {
        @_noLocks get { played.load(ordering: .relaxed) == end.load(ordering: .acquiring) }
    }

    /// Adds what comes next to what is in `left` and `right`, with a pulse of this depth. Gives how
    /// much of it was not there in time. That is not skipped: it comes late.
    @_noLocks
    func play(
        _ toLeft: UnsafeMutablePointer<Float>, _ toRight: UnsafeMutablePointer<Float>,
        _ frames: Int, depth: Double
    ) -> Int {
        // Asked before `written` is, which then grows no more.
        let isWhole = end.load(ordering: .acquiring) != .max
        let from = played.load(ordering: .relaxed)
        let count = min(frames, written.load(ordering: .acquiring) - from)
        for i in 0..<count {
            let place = (from + i) & (Self.capacity - 1)
            let pulse = self.pulse.pointee.next(at: Double(from + i) / Self.rate, depth: depth)
            let gain = Float(pulse * self.gain)
            toLeft[i] += left[place] * gain
            toRight[i] += right[place] * gain
        }
        played.store(from + count, ordering: .releasing)
        return isWhole ? 0 : frames - count
    }
}
