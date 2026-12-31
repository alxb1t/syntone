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
    let written: Atomic<Int>
    /// Counted from the start of the track. It stands still while the player is paused.
    let played: Atomic<Int>
    /// Where the track ends. That is where its file says, or before, when it cannot be read so far.
    private let end: Atomic<Int>
    /// 0 before its start, 1 while it sounds, 2 when it is over or never will.
    private let state = Atomic(0)
    /// Only the audio thread touches them, from the start of the track on.
    private let pulse = UnsafeMutablePointer<Pulse>.allocate(capacity: 1)
    private let fades = UnsafeMutablePointer<Fades>.allocate(capacity: 1)
    /// In how many frames it comes in. Until it has started, those that were asked for.
    let fade = Atomic(0)
    /// How far its pulse dips. Any thread may change it, and it goes there smoothly.
    let depth = Atomic(0.0)

    /// What each sample is multiplied by, besides its pulse and its fades.
    private let gain: Double

    /// `length` is the one of the track, and it begins at `from`, both in frames. `beats` are its own, in
    /// seconds.
    init(length: Int, from: Int, beats: [Double], gain: Double) {
        end = Atomic(length)
        written = Atomic(from)
        played = Atomic(from)
        self.gain = gain
        pulse.initialize(to: Pulse(beats: beats))
        fades.initialize(to: Fades(length: length))
    }

    deinit {
        pulse.deinitialize(count: 1)
        pulse.deallocate()
        fades.deallocate()
        left.deallocate()
        right.deallocate()
    }

    // MARK: For the thread that writes

    var isWhole: Bool { written.load(ordering: .relaxed) >= end.load(ordering: .relaxed) }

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

    /// There is no more of the track than what is written.
    func breakOff() {
        end.store(written.load(ordering: .relaxed), ordering: .releasing)
    }

    // MARK: For all threads

    var hasStarted: Bool { state.load(ordering: .acquiring) > 0 }

    /// Nothing is heard of it any more, and the audio thread will not touch it again.
    var isOver: Bool { state.load(ordering: .acquiring) == 2 }

    /// For the one that it belongs to now. It is the last thing that does with it.
    @_noLocks
    func letGo() { state.store(2, ordering: .releasing) }

    // MARK: For the audio thread

    /// It comes in over at most so many frames.
    @_noLocks
    func start(in frames: Int) {
        let from = played.load(ordering: .relaxed)
        fades.pointee.end(at: end.load(ordering: .acquiring), from: from)
        fade.store(fades.pointee.come(in: frames, from: from), ordering: .relaxed)
        state.store(1, ordering: .releasing)
    }

    /// It goes, over at most so many frames from now on.
    @_noLocks
    func leave(in frames: Int) {
        fades.pointee.leave(in: frames, from: played.load(ordering: .relaxed))
    }

    /// So many frames of it are still to be heard.
    var remaining: Int {
        @_noLocks get { fades.pointee.stop - played.load(ordering: .relaxed) }
    }

    /// So many are played before the fade at its end begins. None or fewer: it has begun.
    var beforeItsEnd: Int {
        @_noLocks get { fades.pointee.endsFrom - played.load(ordering: .relaxed) }
    }

    /// How long the fade at its end is, in frames.
    var atItsEnd: Int {
        @_noLocks get { fades.pointee.atItsEnd }
    }

    /// How loud it is now, compared with others.
    var level: Double {
        @_noLocks get { gain * fades.pointee.gain(at: played.load(ordering: .relaxed)) }
    }

    /// Adds what comes next to what is in `left` and `right`. Gives how much that was, and how much
    /// more it was to be that was not there in time. That is not skipped: it comes late.
    @_noLocks
    func play(
        _ toLeft: UnsafeMutablePointer<Float>, _ toRight: UnsafeMutablePointer<Float>,
        _ frames: Int
    ) -> (played: Int, missed: Int) {
        let from = played.load(ordering: .relaxed)
        fades.pointee.end(at: end.load(ordering: .acquiring), from: from)
        let wanted = max(0, min(frames, remaining))
        let count = min(wanted, written.load(ordering: .acquiring) - from)
        let depth = depth.load(ordering: .relaxed)
        for i in 0..<count {
            let place = from + i
            let pulse = self.pulse.pointee.next(at: Double(place) / Self.rate, depth: depth)
            let gain = Float(pulse * self.gain * fades.pointee.gain(at: place))
            toLeft[i] += left[place & (Self.capacity - 1)] * gain
            toRight[i] += right[place & (Self.capacity - 1)] * gain
        }
        played.store(from + count, ordering: .releasing)
        return (count, wanted - count)
    }
}
