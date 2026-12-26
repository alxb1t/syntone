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
    /// Called for each voice that has come to its end.
    var onEnded: (Voice) -> Void = { _ in }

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

    /// It sounds at once, or with the next `play`. False when too many sound already.
    func add(_ voice: Voice) -> Bool { stage.add(voice) }

    /// All goes on where it was paused.
    func play() throws {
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
        stage.isOn = false
        Task {
            while !stage.isSilent {
                // Meanwhile it plays again, or the engine has stopped by itself.
                guard !stage.isOn, engine.isRunning else { return }
                try? await Task.sleep(for: .milliseconds(10))
            }
            rest()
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
        let ended = stage.feed()
        if ended.isEmpty { return }
        Task { @MainActor in
            for voice in ended { onEnded(voice) }
        }
    }
}
