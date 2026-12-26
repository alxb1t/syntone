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

    private let library: LibraryFile
    private let output: Output
    /// The turn of the track that sounds, or is paused.
    private var voice: Voice?
    /// The first seconds are being read.
    private(set) var isOpening = false

    public init(library: LibraryFile, output: Output) {
        self.library = library
        self.output = output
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

    private func open(_ track: Track) async {
        let opened = try? await Voice.open(library.audio(of: track))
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
