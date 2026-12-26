import AVFoundation
import Synchronization

/// All that sounds, and the one thing the audio thread runs: it adds the voices up, 48,000 times a
/// second.
///
/// `@_noLocks` lets the compiler refuse whatever could make that thread wait: a lock, memory, a
/// reference that is counted.
///
/// Unchecked: an `InlineArray` is not `Sendable` yet, though all that is in it here is.
final class Stage: @unchecked Sendable {
    /// The way from silence to the full sound and back, in frames: 20 ms, so that nothing clicks.
    static let soft = 960

    /// What the audio thread plays. It empties the place of a voice that is over; only then the voice
    /// may be let go of.
    private let places = InlineArray<8, Atomic<UnsafeMutablePointer<Sound>?>> { _ in Atomic(nil) }
    /// The same voices, for all other threads.
    private let voices = Mutex<[Voice]>([])
    private let wanted = Atomic(false)
    /// Of the pulse, for all voices.
    private let wantedDepth = Atomic(0.0)
    /// How far it is on the way to the full sound, from 0 to `soft`.
    private let level = Atomic(0)
    private let wantedVolume = Atomic(1.0)
    /// Only the audio thread touches it.
    private let smoothVolume = UnsafeMutablePointer<Smooth>.allocate(capacity: 1)
    private let late = Atomic(0)

    init() { smoothVolume.initialize(to: Smooth(1, constant: 0.01)) }

    deinit { smoothVolume.deallocate() }

    /// Whether it is to be heard. When not, all voices stand still, once the sound has gone out.
    var isOn: Bool {
        get { wanted.load(ordering: .acquiring) }
        set { wanted.store(newValue, ordering: .releasing) }
    }

    /// How far the pulse dips, in all voices from now on.
    var depth: Double {
        get { wantedDepth.load(ordering: .relaxed) }
        set { wantedDepth.store(newValue, ordering: .relaxed) }
    }

    /// What all the sound is multiplied by. It goes there smoothly.
    var volume: Double {
        get { wantedVolume.load(ordering: .relaxed) }
        set { wantedVolume.store(newValue, ordering: .relaxed) }
    }

    var isSilent: Bool { !isOn && level.load(ordering: .acquiring) == 0 }

    /// So many frames were not read in time, of all voices so far. Each was a hole in the sound.
    var missed: Int { late.load(ordering: .relaxed) }

    /// It sounds from now on, or from when the stage is on. False when there is no place for it.
    func add(_ voice: Voice) -> Bool {
        voices.withLock { voices in
            for i in places.indices
            where places[i].compareExchange(
                expected: nil, desired: voice.sound, ordering: .acquiringAndReleasing
            ).exchanged {
                voices.append(voice)
                return true
            }
            return false
        }
    }

    /// Reads all voices on, and gives those that are over and were let go of.
    func feed() -> [Voice] {
        let (playing, over) = voices.withLock { voices in
            let over = voices.filter { !isPlaying($0) }
            voices.removeAll { voice in over.contains { $0 === voice } }
            return (voices, over)
        }
        for voice in playing { voice.readOn() }  // without the lock: the disk can take its time
        return over
    }

    private func isPlaying(_ voice: Voice) -> Bool {
        places.indices.contains { places[$0].load(ordering: .acquiring) == voice.sound }
    }

    /// The next `frames`. For the audio thread.
    @_noLocks
    func render(
        _ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, _ frames: Int
    ) {
        left.update(repeating: 0, count: frames)
        right.update(repeating: 0, count: frames)
        let isOn = wanted.load(ordering: .acquiring)
        var level = level.load(ordering: .relaxed)
        let count = isOn ? frames : min(frames, level)
        let depth = wantedDepth.load(ordering: .relaxed)

        for i in places.indices {
            guard let sound = places[i].load(ordering: .acquiring) else { continue }
            let missed = sound.pointee.play(left, right, count, depth: depth)
            if missed > 0 { late.add(missed, ordering: .relaxed) }
            if sound.pointee.isOver { places[i].store(nil, ordering: .releasing) }
        }

        let volume = wantedVolume.load(ordering: .relaxed)
        if level == 0 { smoothVolume.pointee.now = volume }  // in silence nothing can click
        for i in 0..<count {
            level = isOn ? min(level + 1, Self.soft) : level - 1
            let gain = Float(
                smoothVolume.pointee.next(to: volume) * Double(level) / Double(Self.soft))
            left[i] *= gain
            right[i] *= gain
        }
        self.level.store(level, ordering: .releasing)
    }

    /// What the audio engine plays.
    func node() -> AVAudioSourceNode {
        AVAudioSourceNode(format: TrackFile.format) { _, _, frames, output in
            self.render(into: output, Int(frames))
            return noErr
        }
    }

    @_noLocks
    private func render(into output: UnsafeMutablePointer<AudioBufferList>, _ frames: Int) {
        // The second channel lies behind the first, which is all that the type tells of. The memory is
        // the audio system's, and stays where it is until this is done.
        let channels = withUnsafeMutablePointer(to: &output.pointee.mBuffers) { $0 }
        guard let left = channels[0].mData, let right = channels[1].mData else { return }
        render(
            left.assumingMemoryBound(to: Float.self), right.assumingMemoryBound(to: Float.self),
            frames)
    }
}
