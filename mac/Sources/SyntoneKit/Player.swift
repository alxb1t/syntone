import Foundation
import Observation

/// What a window shows and its buttons do. There is one for the whole app.
@MainActor @Observable public final class Player {
    /// Whether the library was read. Until then there is nothing to say of it.
    public private(set) var isLoaded = false
    /// Why the library cannot be used.
    public private(set) var refusal: LibraryRefusal?
    /// The one that plays, or would with a press of Play. Nil when there is none.
    public private(set) var track: Track?
    /// What was asked for last. The sound comes once the first seconds of the track are read.
    public private(set) var isPlaying = false
    /// At the last press of Play the track could not be played.
    public private(set) var isBroken = false
    /// How strong the music pulses.
    public private(set) var pulse = PulseStrength.medium
    /// Why the last change could not be saved. It holds until the app quits.
    public private(set) var notSaved: LibraryRefusal?
    /// From 0 to 100.
    public private(set) var volume: Double

    private let library: LibraryFile
    private let output: Output
    private let defaults: UserDefaults
    /// The turn of the track that sounds, or is paused.
    private var voice: Voice?
    @ObservationIgnored private(set) lazy var pulses = InTurn<PulseStrength> { [weak self] in
        await self?.save(pulse: $0)
    }
    /// It was set here, which goes before what the library says when it is read after that.
    private var isPulseSet = false
    /// The first seconds are being read.
    private(set) var isOpening = false

    /// `defaults` keep the volume, which is this app's own. One from the command line, `-volume 0`,
    /// goes before it.
    public init(library: LibraryFile, output: Output, defaults: UserDefaults) {
        self.library = library
        self.output = output
        self.defaults = defaults
        volume = Self.volume(in: defaults) ?? 100
        output.volume = volume
        output.onProgress = { [weak self] in self?.progress() }
    }

    public func load() async {
        do {
            let (library, settings) = (try await library.read(), try await library.settings())
            if let settings, !isPulseSet { pulse = settings.pulse }
            track = library.tracks.first
        } catch {
            refusal = error
        }
        output.strength = pulse
        isLoaded = true
    }

    public func play() {
        guard let track else { return }
        isPlaying = true
        isBroken = false
        if voice != nil {
            sound()
        } else if !isOpening {
            isOpening = true
            Task { await open(track) }
        }
    }

    public func pause() {
        isPlaying = false
        output.pause()
    }

    /// It is heard at once.
    public func setPulse(_ pulse: PulseStrength) {
        isPulseSet = true
        self.pulse = pulse
        output.strength = pulse
        pulses.save(pulse)
    }

    /// The music goes on, whether it can be saved or not.
    private func save(pulse: PulseStrength) async {
        do {
            try await library.save(pulse: pulse)
            notSaved = nil
        } catch {
            notSaved = error
        }
    }

    public func setVolume(_ volume: Double) {
        self.volume = volume
        output.volume = volume
        defaults.set(volume, forKey: Self.volumeKey)
    }

    private static let volumeKey = "volume"

    /// Nil when there is none, or something else.
    private static func volume(in defaults: UserDefaults) -> Double? {
        let kept = defaults.object(forKey: volumeKey)
        // From the command line comes a text.
        guard let volume = kept as? Double ?? (kept as? String).flatMap(Double.init),
            (0...100).contains(volume)
        else { return nil }
        return volume
    }

    private func open(_ track: Track) async {
        let opened = try? await Voice.open(
            library.audio(of: track), beats: track.beats, loudness: track.loudness)
        isOpening = false
        guard let opened else {
            broken()
            return
        }
        output.start(opened)
        voice = opened
        if isPlaying { sound() }  // or it was paused meanwhile
    }

    private func sound() {
        do {
            try output.play()
        } catch {
            broken()
        }
    }

    private func broken() {
        pause()
        isBroken = true
    }

    private func progress() {
        guard let voice, voice.isOver else { return }
        self.voice = nil
        pause()
    }
}
