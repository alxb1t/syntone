import AVFoundation
import Synchronization

/// All that sounds, and the one thing the audio thread runs: it adds the voices up, 48,000 times a
/// second, and lets one track go over into the next at the very sample.
///
/// A voice is put before the audio thread in one of two doors: `now` is for the one that starts at
/// once, for which all others leave, and `next` for the one that starts where the current one begins
/// to end. There is one voice in a door at most. As long as the audio thread has not taken it from
/// there it never touches it, so it can be replaced or taken back.
///
/// `@_noLocks` lets the compiler refuse whatever could make that thread wait: a lock, memory, a
/// reference that is counted.
///
/// Unchecked: `scene` and `voices` are what is not `Sendable`, and each says who may touch it.
final class Stage: @unchecked Sendable {
    /// The way from silence to the full sound and back, in frames: 20 ms, so that nothing clicks.
    static let soft = 960

    private typealias Place = UnsafeMutablePointer<Sound>

    private let now = Atomic<Place?>(nil)
    private let next = Atomic<Place?>(nil)
    /// All that sounds is to be gone in so many frames. Below 0 nobody wants that.
    private let silence = Atomic(-1)
    /// All voices that are not over, those in the doors too. This holds them for the audio thread,
    /// which cannot.
    private let voices = Mutex<[Voice]>([])
    private let wanted = Atomic(false)
    /// Of the pulse, for all voices.
    private let wantedDepth = Atomic(0.0)
    /// How far it is on the way to the full sound, from 0 to `soft`.
    private let level = Atomic(0)
    private let wantedVolume = Atomic(1.0)
    private let isShut = Atomic(false)
    private let late = Atomic(0)
    private let heard = Atomic(0)
    private let hollow = Atomic(0)

    /// What only the audio thread touches.
    private struct Scene {
        /// Those that sound. More than two of them are there only after quick presses.
        var places = InlineArray<8, Place?>(repeating: nil)
        /// The one that `next` waits for. Nil when it is over.
        var current: Place?
        /// Nobody wants to hear the rest of those that are there.
        var isUnwanted = false
        var volume = Smooth(1, constant: 0.01)
    }
    private let scene = UnsafeMutablePointer<Scene>.allocate(capacity: 1)

    init() { scene.initialize(to: Scene()) }

    deinit { scene.deallocate() }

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

    var isSilent: Bool { isCut || (!isOn && level.load(ordering: .acquiring) == 0) }

    // MARK: When the sound cannot go where it went

    /// From the very next sample on nothing is heard, and all voices stand still. Any thread may call
    /// it. It is no soft way out: this is for when there is nobody left to hear one.
    func cut() { isShut.store(true, ordering: .sequentiallyConsistent) }

    var isCut: Bool { isShut.load(ordering: .sequentiallyConsistent) }

    /// The way back, from silence. Only while no audio thread runs.
    func mend() {
        level.store(0, ordering: .relaxed)
        isShut.store(false, ordering: .sequentiallyConsistent)
    }

    /// So many frames were not read in time, of all voices so far. Each was a hole in the sound.
    var missed: Int { late.load(ordering: .relaxed) }

    /// In so many frames there was sound so far, of one track or of more.
    var sounded: Int { heard.load(ordering: .relaxed) }

    /// In so many frames it was on and there was no sound, for the next track was not there yet or none
    /// was to come.
    var unfilled: Int { hollow.load(ordering: .relaxed) }

    /// Whether a voice sounds or is still to come, or would if the stage were on.
    var isBusy: Bool { voices.withLock { $0.contains { !$0.isOver } } }

    // MARK: The doors, for one thread

    /// The voice starts at once, or with the stage when that is off, and comes in over `fade` frames
    /// while all others leave. A voice that was to start and has not yet never does.
    func start(_ voice: Voice, fade: Int = 0) {
        clear(next)
        put(voice, in: now, fade: fade)
    }

    /// The voice starts where the one that starts or sounds last begins to end, and fades in as long as
    /// that one fades out. When it comes too late for that it starts at once, and fades in over `late`
    /// frames.
    func queue(_ voice: Voice, late: Int = 0) {
        put(voice, in: next, fade: late)
    }

    /// The voice waits no longer, and can be given again. False when it has started, and sounds.
    func takeBack(_ voice: Voice) -> Bool {
        voices.withLock { voices in
            guard
                next.compareExchange(
                    expected: voice.sound, desired: nil, ordering: .acquiringAndReleasing
                ).exchanged
            else { return false }
            voices.removeAll { $0 === voice }
            return true
        }
    }

    /// All that sounds leaves within so many frames, and is not heard any more when the stage is off
    /// before that. What has not started never does.
    func empty(in frames: Int) {
        clear(next)
        clear(now)
        silence.store(frames, ordering: .releasing)
    }

    private func put(_ voice: Voice, in door: borrowing Atomic<Place?>, fade: Int) {
        voices.withLock { $0.append(voice) }
        voice.sound.pointee.fade.store(fade, ordering: .relaxed)
        door.exchange(voice.sound, ordering: .acquiringAndReleasing)?.pointee.letGo()
    }

    private func clear(_ door: borrowing Atomic<Place?>) {
        door.exchange(nil, ordering: .acquiringAndReleasing)?.pointee.letGo()
    }

    // MARK: For the thread that reads

    /// Reads all voices on, and lets go of those that are over.
    func feed() {
        let playing = voices.withLock { voices in
            voices.removeAll(where: \.isOver)
            return voices
        }
        for voice in playing { voice.readOn() }  // without the lock: the disk can take its time
    }

    // MARK: For the audio thread

    /// The next `frames`.
    @_noLocks
    func render(
        _ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, _ frames: Int
    ) {
        left.update(repeating: 0, count: frames)
        right.update(repeating: 0, count: frames)
        if isShut.load(ordering: .sequentiallyConsistent) { return }
        let isOn = wanted.load(ordering: .acquiring)
        var level = level.load(ordering: .relaxed)
        let count = isOn ? frames : min(frames, level)
        let depth = wantedDepth.load(ordering: .relaxed)

        // In this order, the other way round than they are filled: whoever is seen in `next` waits for
        // the one that is seen in `now`, or that came before.
        var waiting = next.load(ordering: .acquiring)
        let coming = isOn && frames > 0 ? now.load(ordering: .acquiring) : nil
        let silence = silence.exchange(-1, ordering: .acquiringAndReleasing)
        if silence >= 0 { leave(in: silence) }
        if level == 0, scene.pointee.isUnwanted { drop() }
        if let coming, !start(coming) { waiting = nil }

        var (done, filled) = (0, 0)
        while true {
            if isOn, let waiting { goOver(to: waiting) }
            if done == count { break }
            var part = count - done
            if let current = scene.pointee.current, current.pointee.beforeItsEnd > 0 {
                part = min(part, current.pointee.beforeItsEnd)
            }
            filled += play(left + done, right + done, part, depth: depth)
            done += part
        }

        if isOn { hollow.add(count - filled, ordering: .relaxed) }

        let volume = wantedVolume.load(ordering: .relaxed)
        if level == 0 { scene.pointee.volume.now = volume }  // in silence nothing can click
        for i in 0..<count {
            level = isOn ? min(level + 1, Self.soft) : level - 1
            let gain = Float(
                scene.pointee.volume.next(to: volume) * Double(level) / Double(Self.soft))
            left[i] *= gain
            right[i] *= gain
        }
        self.level.store(level, ordering: .releasing)
    }

    /// Adds up the next `frames` of all that sound. Gives in how many of them there was any.
    @_noLocks
    private func play(
        _ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, _ frames: Int,
        depth: Double
    ) -> Int {
        var longest = 0
        for i in scene.pointee.places.indices {
            guard let sound = scene.pointee.places[i] else { continue }
            let (played, missed) = sound.pointee.play(left, right, frames, depth: depth)
            longest = max(longest, played)
            if missed > 0 { late.add(missed, ordering: .relaxed) }
            if sound.pointee.remaining <= 0 { empty(i) }
        }
        heard.add(longest, ordering: .relaxed)
        return longest
    }

    /// The voice in `now` starts, if it is still there. False when no place is free: it stays in its
    /// door then, for 20 ms at most.
    @_noLocks
    private func start(_ voice: Place) -> Bool {
        guard let place = freePlace() else {
            hurry()
            return false
        }
        guard take(voice, from: now) else { return true }
        let fade = voice.pointee.fade.load(ordering: .relaxed)
        let isAlone = isAlone
        leave(in: fade)
        enter(voice, at: place, fade: isAlone ? min(fade, Self.soft) : fade)
        return true
    }

    /// The voice in `next` starts, if the time has come for it.
    @_noLocks
    private func goOver(to voice: Place) {
        let current = scene.pointee.current
        if let current, current.pointee.beforeItsEnd > 0 { return }
        guard let place = freePlace() else {
            hurry()
            return
        }
        guard take(voice, from: next) else { return }
        if let current, current.pointee.beforeItsEnd == 0 {
            enter(voice, at: place, fade: current.pointee.atItsEnd)
        } else {
            let late = voice.pointee.fade.load(ordering: .relaxed)
            enter(voice, at: place, fade: isAlone ? min(late, Self.soft) : late)
        }
    }

    /// False when it is no longer there. Until then nothing of it may be touched.
    @_noLocks
    private func take(_ voice: Place, from door: borrowing Atomic<Place?>) -> Bool {
        door.compareExchange(expected: voice, desired: nil, ordering: .acquiringAndReleasing)
            .exchanged
    }

    @_noLocks
    private func enter(_ voice: Place, at place: Int, fade: Int) {
        voice.pointee.start(in: fade)
        scene.pointee.places[place] = voice
        scene.pointee.current = voice
        scene.pointee.isUnwanted = false
        // Two places are to be free again soon, for a press and for a track that ends, so that neither
        // has to wait.
        var free = 0
        for i in scene.pointee.places.indices where scene.pointee.places[i] == nil { free += 1 }
        if free < 2 { hurry() }
    }

    /// Nothing is heard, or not for longer than a click lasts.
    private var isAlone: Bool {
        @_noLocks get {
            for i in scene.pointee.places.indices {
                if let sound = scene.pointee.places[i], sound.pointee.remaining > Self.soft {
                    return false
                }
            }
            return true
        }
    }

    @_noLocks
    private func freePlace() -> Int? {
        for i in scene.pointee.places.indices where scene.pointee.places[i] == nil { return i }
        return nil
    }

    /// The quietest one of those that leave gives way, quickly and yet without a click.
    @_noLocks
    private func hurry() {
        var quietest: Place?
        for i in scene.pointee.places.indices {
            guard let sound = scene.pointee.places[i], sound != scene.pointee.current,
                sound.pointee.remaining > Self.soft
            else { continue }
            if let other = quietest, other.pointee.level <= sound.pointee.level { continue }
            quietest = sound
        }
        quietest?.pointee.leave(in: Self.soft)
    }

    /// All that sounds leaves.
    @_noLocks
    private func leave(in frames: Int) {
        for i in scene.pointee.places.indices {
            scene.pointee.places[i]?.pointee.leave(in: frames)
        }
        scene.pointee.current = nil
        scene.pointee.isUnwanted = true
    }

    /// What is not wanted is gone, without a sound.
    @_noLocks
    private func drop() {
        for i in scene.pointee.places.indices { empty(i) }
        scene.pointee.isUnwanted = false
    }

    @_noLocks
    private func empty(_ place: Int) {
        guard let sound = scene.pointee.places[place] else { return }
        scene.pointee.places[place] = nil
        if scene.pointee.current == sound { scene.pointee.current = nil }
        sound.pointee.letGo()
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
