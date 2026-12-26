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
    /// From 0 to 100.
    public private(set) var volume: Double

    private let library: LibraryFile
    private let output: Output
    private let defaults: UserDefaults
    /// The turn of the track that sounds, or is paused.
    private var voice: Voice?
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
        output.onEnded = { [weak self] in self?.ended($0) }
    }

    public func load() async {
        do {
            track = try await library.read().first
        } catch {
            refusal = error
        }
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
        guard let opened, output.add(opened) else {
            broken()
            return
        }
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

    private func ended(_ voice: Voice) {
        guard voice === self.voice else { return }
        self.voice = nil
        pause()
    }
}
