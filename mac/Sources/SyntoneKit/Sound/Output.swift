import AVFoundation

/// Where all tracks sound: the loudspeakers, or whatever else the engine plays to.
@MainActor public final class Output {
    /// The voices are read on so often, in seconds. They have memory for many times that.
    private nonisolated static let interval = 0.25

    private nonisolated let stage = Stage()
    private let engine: AVAudioEngine
    private let reader = DispatchQueue(
        label: "syntone.reader", qos: .userInitiated, autoreleaseFrequency: .workItem)
    private var timer: (any DispatchSourceTimer)?
    /// From 0 to 100.
    var volume = 100.0 {
        // Squared, a step sounds about as large anywhere on the way, as on the web.
        didSet { stage.volume = (volume / 100) * (volume / 100) }
    }
    /// How strong all tracks pulse. A change is heard at once.
    var strength = PulseStrength.off {
        didSet { stage.depth = strength.depth }
    }
    /// Called a few times a second while it plays, and once more when it has paused: a voice may have
    /// started or be over since, and more has sounded.
    var onProgress: () -> Void = {}
    /// Counts the calls of `play`, `pause` and `stop`.
    private var presses = 0

    public init(engine: AVAudioEngine = AVAudioEngine()) {
        self.engine = engine
        let node = stage.node()
        engine.attach(node)
        do {
            try engine.connectNode(node, to: engine.mainMixerNode, format: TrackFile.format)
        } catch {
            fatalError("The mixer takes any rate, and yet: \(error)")
        }
    }

    isolated deinit { rest() }

    /// So many frames were not there in time, and were a hole in the sound.
    var missed: Int { stage.missed }

    /// In so many frames there was sound so far, a fade counted once.
    var sounded: Int { stage.sounded }

    /// Whether a voice sounds or is still to come, or would with `play`.
    var isBusy: Bool { stage.isBusy }

    /// The voice starts at once, or with the next `play`. It comes in over `fade` frames while all
    /// others leave, or quickly when there are none.
    func start(_ voice: Voice, fade: Int = 0) { stage.start(voice, fade: fade) }

    /// The voice starts at the very sample where the one before it begins to end. When it comes too late
    /// for that it starts at once, and fades in over `late` frames.
    func queue(_ voice: Voice, late: Int = 0) { stage.queue(voice, late: late) }

    /// The voice that waits for the end of the one before does so no longer, and can be given again.
    /// False when it has started.
    func takeBack(_ voice: Voice) -> Bool { stage.takeBack(voice) }

    /// Paused, with nothing left of what was paused: it is not heard again.
    func empty() { stage.empty(in: Stage.soft) }

    /// All goes on where it was paused.
    func play() throws {
        presses += 1
        if !engine.isRunning { try engine.start() }
        stage.isOn = true
        guard timer == nil else { return }
        let timer = DispatchSource.makeTimerSource(queue: reader)
        timer.setEventHandler { @Sendable [weak self] in self?.feed() }
        timer.schedule(deadline: .now(), repeating: Self.interval)
        timer.resume()
        self.timer = timer
    }

    func pause() {
        presses += 1
        stage.isOn = false
        Task {
            while !stage.isSilent {
                // Meanwhile it plays again, or the engine has stopped by itself.
                guard !stage.isOn, engine.isRunning else { return }
                try? await Task.sleep(for: .milliseconds(10))
            }
            rest()
            onProgress()
        }
    }

    /// All fades out over so many frames, and then it pauses.
    func stop(fade: Int) {
        presses += 1
        let press = presses
        stage.empty(in: fade)
        Task {
            while stage.isBusy, engine.isRunning {
                try? await Task.sleep(for: .milliseconds(10))
                if press != presses { return }
            }
            pause()
        }
    }

    /// Nothing is read or asked for until the next `play`.
    private func rest() {
        engine.pause()
        timer?.cancel()
        timer = nil
    }

    /// Reads all voices on. The timer calls it.
    nonisolated func feed() {
        stage.feed()
        Task { @MainActor in onProgress() }
    }
}
