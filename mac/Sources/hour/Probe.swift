import AVFoundation
import CoreAudio
import Synchronization

/// Sits at the way out of the engine, between it and the loudspeakers, and measures each time that they
/// ask for sound: how long the answer took, and whether they went on without one.
///
/// It is the audio thread that calls it, so there is nothing in it that could wait.
final class Probe: Sendable {
    /// All of the times are in seconds.
    struct Measured {
        /// So much sound the loudspeakers have asked for.
        var asked = 0.0
        /// So often.
        var renders = 0
        /// The answer took longer than its sound lasts.
        var overlong = 0
        /// The loudspeakers have gone on without it.
        var skipped = 0
        /// The audio system said that this program was too late.
        var overloads = 0
        var late: Int { overlong + skipped + overloads }
        /// So much of the time that its sound lasts the slowest answer took, and all together.
        var longest = 0.0
        var share = 0.0
    }

    private let frames = Atomic(0.0)
    private let renders = Atomic(0)
    private let overlong = Atomic(0)
    private let skipped = Atomic(0)
    private let longest = Atomic(0.0)
    private let spent = Atomic(0.0)
    private let overloads = Atomic(0)
    /// Only the audio thread touches them, but for `begin`, while there is none.
    private let began = Atomic(0.0)
    private let due = Atomic(-1.0)
    private let rate = Atomic(0.0)
    /// The stretch that plays, by the clock of the Mac. Below 0 none has begun.
    private let from = Atomic(-1.0)
    private let to = Atomic(0.0)
    /// So much was asked for before it.
    private let before = Atomic(0.0)

    @MainActor func watch(_ engine: AVAudioEngine) {
        engine.outputNode.withAudioUnit { unit in
            guard let unit else { return }
            AudioUnitAddRenderNotify(unit, Self.render, Unmanaged.passRetained(self).toOpaque())
        }
    }

    /// The engine is about to start, so its loudspeakers count anew.
    func begin(at rate: Double) {
        self.rate.store(rate, ordering: .relaxed)
        due.store(-1, ordering: .sequentiallyConsistent)
    }

    /// The stretch so far. Nil when nothing was asked for since `endStretch`.
    var stretch: Wall.Stretch? {
        let from = from.load(ordering: .relaxed)
        guard from >= 0 else { return nil }
        return Wall.Stretch(
            from: from, to: to.load(ordering: .relaxed),
            asked: frames.load(ordering: .relaxed) - before.load(ordering: .relaxed))
    }

    /// The next one begins when the loudspeakers ask again. Only while no audio thread runs.
    func endStretch() {
        before.store(frames.load(ordering: .relaxed), ordering: .relaxed)
        from.store(-1, ordering: .sequentiallyConsistent)
    }

    /// Has it told when this device had to go on without this program.
    func watchOverloads(of device: AudioObjectID) {
        var property = AudioObjectPropertyAddress(
            mSelector: kAudioDeviceProcessorOverload, mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        AudioObjectAddPropertyListenerBlock(device, &property, nil) { @Sendable [self] _, _ in
            overloads.add(1, ordering: .relaxed)
        }
    }

    var measured: Measured {
        let asked = frames.load(ordering: .relaxed)
        return Measured(
            asked: asked, renders: renders.load(ordering: .relaxed),
            overlong: overlong.load(ordering: .relaxed),
            skipped: skipped.load(ordering: .relaxed),
            overloads: overloads.load(ordering: .relaxed),
            longest: longest.load(ordering: .relaxed),
            share: asked > 0 ? spent.load(ordering: .relaxed) / asked : 0)
    }

    private static let render: AURenderCallback = { probe, flags, time, bus, frames, _ in
        guard bus == 0 else { return noErr }
        let probe = Unmanaged<Probe>.fromOpaque(probe)
        let isBefore = flags.pointee.contains(.unitRenderAction_PreRender)
        probe._withUnsafeGuaranteedRef {
            if isBefore {
                $0.willRender(time.pointee.mSampleTime, Double(frames))
            } else if flags.pointee.contains(.unitRenderAction_PostRender) {
                $0.hasRendered(Double(frames))
            }
        }
        return noErr
    }

    /// The clock of the Mac, in seconds.
    static func now() -> Double {
        Double(AudioConvertHostTimeToNanos(AudioGetCurrentHostTime())) / 1e9
    }

    private func willRender(_ place: Double, _ count: Double) {
        let due = due.load(ordering: .relaxed)
        if due >= 0, abs(place - due) > 0.5 { skipped.add(1, ordering: .relaxed) }
        self.due.store(place + count, ordering: .relaxed)
        let now = Self.now()
        began.store(now, ordering: .relaxed)
        if from.load(ordering: .relaxed) < 0 { from.store(now, ordering: .relaxed) }
    }

    private func hasRendered(_ count: Double) {
        let took = Self.now() - began.load(ordering: .relaxed)
        let lasts = count / rate.load(ordering: .relaxed)
        if took > lasts { overlong.add(1, ordering: .relaxed) }
        add(took, to: spent)
        add(lasts, to: frames)
        to.store(began.load(ordering: .relaxed) + lasts, ordering: .relaxed)
        renders.add(1, ordering: .relaxed)
        if took / lasts > longest.load(ordering: .relaxed) {
            longest.store(took / lasts, ordering: .relaxed)
        }
    }

    /// Only one thread adds.
    private func add(_ value: Double, to sum: borrowing Atomic<Double>) {
        sum.store(sum.load(ordering: .relaxed) + value, ordering: .relaxed)
    }
}
