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
    /// Called when it has paused by itself: the headphones were unplugged, or there is nothing else that
    /// it could play to.
    var onGone: () -> Void = {}
    /// Called before each start of the engine.
    package var onStart: () -> Void = {}
    /// Counts the calls of `play`, `pause` and `stop`.
    private var presses = 0

    private let loudspeakers: any Loudspeakers
    private let time: Time
    /// Where the sound goes since the last start of the engine.
    private(set) var loudspeaker: Loudspeaker?
    /// It was asked to play, and not to pause since.
    private var isWanted = false
    /// On the way to other loudspeakers.
    private var moving: Task<Void, Never>?
    private var watching: (any NSObjectProtocol)?

    /// The engine plays to the loudspeakers that are chosen in the Mac's settings.
    public convenience init(engine: AVAudioEngine = AVAudioEngine()) {
        self.init(engine: engine, loudspeakers: SystemLoudspeakers(engine: engine), time: .system)
    }

    init(engine: AVAudioEngine, loudspeakers: any Loudspeakers, time: Time) {
        self.engine = engine
        self.loudspeakers = loudspeakers
        self.time = time
        let node = stage.node()
        engine.attach(node)
        do {
            try engine.connectNode(node, to: engine.mainMixerNode, format: TrackFile.format)
        } catch {
            fatalError("The mixer takes any rate, and yet: \(error)")
        }
        loudspeakers.onLost = { [weak self, stage] in
            stage.cut()
            Task { @MainActor in self?.look() }
        }
        loudspeakers.onChange = { [weak self] in self?.look() }
        // The engine has stopped by itself, as the loudspeakers have another rate now, or more channels.
        watching = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
        ) { [weak self] _ in
            Task { @MainActor in self?.look() }
        }
    }

    isolated deinit {
        watching.map(NotificationCenter.default.removeObserver)
        moving?.cancel()
        rest()
    }

    /// So many frames were not there in time, and were a hole in the sound.
    package var missed: Int { stage.missed }

    /// In so many frames it played and there was nothing to play. That is a hole too.
    package var unfilled: Int { stage.unfilled }

    /// In so many frames there was sound so far, a fade counted once.
    package var sounded: Int { stage.sounded }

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

    /// All goes on where it was paused. On the way to other loudspeakers it does so anyhow, once it is
    /// there.
    func play() throws {
        presses += 1
        if moving != nil { return }
        try start()
        isWanted = true
    }

    func pause() {
        presses += 1
        isWanted = false
        moving?.cancel()
        moving = nil
        stage.isOn = false
        Task {
            guard await fallSilent(unless: { self.isWanted }) else { return }
            rest()
            onProgress()
        }
    }

    /// Paused when it returns, for the Mac is about to sleep. It waits for the sound to go out softly,
    /// which is a moment.
    func pauseAtOnce() {
        pause()
        let clock = ContinuousClock()
        let end = clock.now + .milliseconds(200)
        while !stage.isSilent, engine.isRunning, clock.now < end { usleep(1_000) }
        rest()
        onProgress()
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

    /// The engine runs, and the stage is on.
    private func start() throws {
        if !engine.isRunning || stage.isCut || loudspeakers.chosen != loudspeaker {
            engine.stop()
            stage.mend()
            // Anew each time: while it was paused anything may have changed.
            guard let chosen = loudspeakers.chosen else { throw NoLoudspeakers() }
            loudspeaker = chosen
            try loudspeakers.connect(to: chosen)
            let format = engine.outputNode.outputFormat(forBus: 0)
            guard format.channelCount > 0 else { throw NoLoudspeakers() }
            try engine.connectNode(
                engine.mainMixerNode, to: engine.outputNode,
                format: AVAudioFormat(
                    standardFormatWithSampleRate: format.sampleRate,
                    channels: min(2, format.channelCount)))
            onStart()
            try engine.start()
        }
        stage.isOn = true
        guard timer == nil else { return }
        let timer = DispatchSource.makeTimerSource(queue: reader)
        timer.setEventHandler { @Sendable [weak self] in self?.feed() }
        timer.schedule(deadline: .now(), repeating: Self.interval)
        timer.resume()
        self.timer = timer
    }

    private struct NoLoudspeakers: Error {}

    /// The stage is off: waits until nothing is heard any more. An engine that has stopped by itself is
    /// silent already. False when it is called off.
    private func fallSilent(unless isCalledOff: () -> Bool) async -> Bool {
        while true {
            if isCalledOff() { return false }
            if stage.isSilent || !engine.isRunning { return true }
            try? await Task.sleep(for: .milliseconds(10))
        }
    }

    /// Nothing is read or asked for until the next start.
    private func rest() {
        engine.stop()
        stage.cut()
        timer?.cancel()
        timer = nil
    }

    // MARK: Other loudspeakers

    /// So long it waits when others are chosen than headphones, or anything that can be unplugged. The
    /// Mac may choose the loudspeakers a moment before it tells that the headphones are gone, and
    /// nothing of the music is to be heard from them then.
    static let doubt = Duration.seconds(1)
    /// So often it tries to play on, every so many milliseconds: loudspeakers that have just come may
    /// not be ready.
    private static let tries = 10
    private static let between = Duration.milliseconds(250)

    /// Something may have changed. While it is paused that does not matter before the next `play`.
    private func look() {
        guard isWanted, moving == nil else { return }
        guard let loudspeaker, loudspeakers.isThere(loudspeaker) else { return giveUp() }
        if loudspeakers.chosen == loudspeaker, engine.isRunning, !stage.isCut { return }
        stage.isOn = false
        moving = Task { await move(from: loudspeaker) }
    }

    /// It plays on where the sound is to go now, from the sample on that is next. Those that the old
    /// loudspeakers had asked for and not played yet are lost, a few hundredths of a second, for nobody
    /// knows which these are.
    private func move(from old: Loudspeaker) async {
        guard await fallSilent(unless: { Task.isCancelled }) else { return }
        stage.cut()
        engine.stop()
        if old.canGo, loudspeakers.chosen != old {
            await time.sleep(time.now() + Self.doubt, .zero)
        }
        for _ in 0..<Self.tries {
            if Task.isCancelled { return }
            guard loudspeakers.isThere(old) else { break }
            do {
                try start()
                moving = nil
                return look()  // it may have changed again meanwhile
            } catch {
                await time.sleep(time.now() + Self.between, .zero)
            }
        }
        if Task.isCancelled { return }
        moving = nil
        giveUp()
    }

    private func giveUp() {
        stage.cut()
        pause()
        onGone()
    }

    /// Reads all voices on. The timer calls it.
    nonisolated func feed() {
        stage.feed()
        Task { @MainActor in onProgress() }
    }
}
