import AVFoundation

@testable import SyntoneKit

/// Loudspeakers that play into a `Recorder`, and that a test chooses, unplugs and sets to another rate.
@MainActor final class TestLoudspeakers: Loudspeakers {
    static let ofTheMac = Loudspeaker(id: 1, canGo: false)
    static let headphones = Loudspeaker(id: 2, canGo: true)
    static let others = Loudspeaker(id: 3, canGo: true)

    var chosen: Loudspeaker? = ofTheMac
    var rate = 48_000.0
    /// So many of the next tries to connect to them do not work.
    var failures = 0
    /// Those that the sound went to, one after the other.
    private(set) var connected: [Loudspeaker] = []
    private var gone: [Loudspeaker] = []

    var onChange: () -> Void = {}
    var onLost: @Sendable () -> Void = {}

    private let engine: AVAudioEngine

    struct NotReady: Error {}

    init(engine: AVAudioEngine) {
        self.engine = engine
        setRate()
    }

    func isThere(_ loudspeaker: Loudspeaker) -> Bool { !gone.contains(loudspeaker) }

    func connect(to loudspeaker: Loudspeaker) throws {
        if failures > 0 {
            failures -= 1
            throw NotReady()
        }
        if engine.manualRenderingFormat.sampleRate != rate { setRate() }
        connected.append(loudspeaker)
    }

    private func setRate() {
        engine.stop()
        engine.disableManualRenderingMode()
        try! engine.enableManualRenderingMode(
            .offline, format: AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2)!,
            maximumFrameCount: 1024)
    }

    /// In the settings of the Mac, or by the Mac itself when these have come.
    func choose(_ loudspeaker: Loudspeaker) {
        chosen = loudspeaker
        onChange()
    }

    /// As Core Audio does it: the engine runs on, and would play to those that are left.
    func unplug(_ loudspeaker: Loudspeaker) {
        gone.append(loudspeaker)
        onLost()
        chosen = Self.ofTheMac
        onChange()
    }

    /// The same, up to the moment in which the app has not had a turn on the main thread yet.
    func beginToUnplug(_ loudspeaker: Loudspeaker) {
        gone.append(loudspeaker)
        onLost()
        chosen = Self.ofTheMac
    }

    /// The engine stops by itself then, and tells it.
    func changeRate(to rate: Double) {
        self.rate = rate
        engine.stop()
        NotificationCenter.default.post(name: .AVAudioEngineConfigurationChange, object: engine)
    }
}
