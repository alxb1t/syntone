import Foundation
import Observation

/// What a window shows and its buttons do: it plays the library without an end. There is one for the
/// whole app. The web app has the same rules in `web/src/player/player.ts`.
@MainActor @Observable public final class Player {
    /// Whether the library was read. Until then there is nothing to say of it.
    public private(set) var isLoaded = false
    /// Why the library cannot be used now: what was read of it before plays on, and nothing is saved. Or
    /// why one track of it is left out, while the others play.
    public private(set) var refusal: LibraryRefusal?
    /// It counts the tracks of each selection.
    public private(set) var library = Library.empty
    /// What is played of the library.
    public private(set) var selection = Selection.everything
    /// The one that plays, or would with a press of Play. Nil when nothing matches the selection.
    public private(set) var track: Track?
    /// How long the track before it takes to fade into this one, in seconds.
    public private(set) var fade = Player.seconds(press)
    /// Whether a track played before this one, in this sitting.
    public private(set) var hasPrevious = false
    /// What was asked for last. The sound comes once the first seconds of the track are read.
    public private(set) var isPlaying = false
    /// At the last press of Play the track could not be played, and neither could another in its place.
    public private(set) var isBroken = false
    /// How long sound has played in this sitting, in whole seconds.
    public private(set) var played = 0
    /// How strong the current track pulses: as its mood does.
    public var pulse: PulseStrength { track.map(pulse(of:)) ?? .medium }
    /// From 0 to 100.
    public private(set) var volume: Double
    /// Why the last change of the selection, or of the pulse, could not be saved. It holds until the
    /// next one that can.
    public var notSaved: LibraryRefusal? { selections.notSaved ?? pulses.notSaved }
    /// The tracks whose last like, or *not for me*, could not be saved, each until something else is
    /// said of it or `forgetNotSaved`.
    public private(set) var tracksNotSaved: [Unsaved] = []

    /// Where the current track is, in seconds from its start. It moves on without telling.
    public var place: Double {
        guard let current = order.current else { return 0 }
        if let part, part.turn == current { return Self.seconds(part.voice.played) }
        return start(of: current)
    }

    /// The session clock: `1:24:07`.
    public var clock: String { Sitting.face(of: played) }
    /// What to offer when nothing matches: the nearest selection that has tracks, and the next wider.
    public var instead: [Selection] { track == nil ? library.instead(of: selection) : [] }

    /// The fade from one track to another after a press, in frames.
    static let press = 48_000
    /// The fade from one place in a track to another, in frames: 0.2 seconds, as in the web app.
    static let seek = 9_600
    /// So much sound lies between two times that the place is kept, in frames: 10 seconds. A track with
    /// no more than that left does not go on there when the app is opened again.
    private static let keeping = 480_000
    /// So often it looks whether the other app has written something.
    static let interval = Duration.seconds(2)

    /// The turn of a track that sounds, or is to.
    private struct Part {
        let turn: Turn
        let voice: Voice
    }

    private enum Opening {
        case underway
        case ready(Voice)
        case broken
    }

    private let file: LibraryFile
    private let output: Output
    private let defaults: UserDefaults
    private let time: Time
    private let open: (Track, Double, [Double]) async throws -> Voice
    private let order: Order
    /// What was read last, without the tracks that are not for me since. `library` is made of it.
    private var stored = Library.empty
    /// All tracks that may have a turn, by their `id`, as the library has them: also those that the
    /// other app took out of it, while they play here or can be gone back to.
    private var known: [String: Track] = [:]
    /// Why the library could not be read at the last look.
    private var unusable: LibraryRefusal?
    /// The tracks that are left out because their beats are no list of numbers, by their `id`: the one
    /// that was found first is the first.
    private var badBeats: [String] = []
    /// The likes that were set here and may not be saved yet, by the `id` of the track. They go before
    /// what is read.
    private var likes: [String: Bool] = [:]
    /// The strengths that were set here and are not saved yet, by the mood. They go before what is read.
    /// One that could not be saved is not kept: the other app may set another, which a later save would
    /// write over.
    private var strengths: [String: PulseStrength] = [:]
    /// Those that are not for me since a moment ago, which may not be saved yet either.
    private var leaving: Set<String> = []
    /// Counts what was saved of a track or a mood. What was read before the last of them is old.
    private var saves = 0
    /// The one that sounds as the current track, or is paused. While that is on its way here, it is the
    /// one before.
    private var part: Part?
    /// The next one. The audio thread starts it, at the very sample where the current one begins to end.
    private var waiting: Part?
    /// All that may be heard, by its track: also what fades out.
    private var voices: [(track: String, voice: Weak)] = []
    private struct Weak { weak var voice: Voice? }
    /// The current turn and the next one, as long as they are not heard.
    private var openings: [Turn: Opening] = [:]
    /// Those that could not be opened since the last press, or since the last track began.
    private var cannot: Set<String> = []
    /// No track is opened before the first press of Play.
    private var hasPlayed = false
    private var sitting: Sitting
    /// So many frames of sound are in the sitting already.
    private var counted = 0
    /// The turn that begins at a place within its track, in seconds, and the fade with which it comes, in
    /// frames: it goes on from where its track was when the app ended, or from where it was moved to. Once
    /// it has sounded there is none: gone back to, that track begins at its start as any other.
    private var midway: (turn: Turn, place: Double, fade: Int)?
    /// So many frames of sound there were when the place was kept last.
    private var kept = 0
    /// Ends the sitting.
    @ObservationIgnored private var ending: Task<Void, Never>?
    /// Looks for what the other app has written.
    @ObservationIgnored private var watching: Task<Void, Never>?
    private var isLooking = false
    /// So often it has looked. For tests.
    private(set) var looks = 0
    let selections: InTurn<Selection>
    let pulses: InTurn<[String: PulseStrength]>
    /// The selection is read once, as soon as there is a library: the one that the other app plays after
    /// that does not follow.
    private var hasSelection = false

    /// `defaults` keep what is this app's own: the volume, and where it was. A volume from the command
    /// line, `-volume 0`, goes before theirs.
    public convenience init(library: LibraryFile, output: Output, defaults: UserDefaults) {
        self.init(library: library, output: output, defaults: defaults, time: .system)
    }

    /// `choose` gives one number of those, by chance. `open` reads the first seconds of a track, from a
    /// place in it on, in seconds, and is given its beats. So much was `played` in this sitting already.
    package init(
        library: LibraryFile, output: Output, defaults: UserDefaults, time: Time,
        played: Duration = .zero,
        choose: @escaping (Range<Int>) -> Int = { .random(in: $0) },
        open: ((Track, Double, [Double]) async throws -> Voice)? = nil
    ) {
        file = library
        self.output = output
        self.defaults = defaults
        self.time = time
        self.open =
            open ?? {
                try await Voice.open(
                    library.audio(of: $0), at: $1, beats: $2, loudness: $0.loudness)
            }
        order = Order(choose: choose)
        let sitting = Sitting(played: played, last: time.now())
        (self.sitting, self.played) = (sitting, sitting.seconds)
        selections = InTurn { selection throws(LibraryRefusal) in
            try await library.save(selection: selection)
        }
        pulses = InTurn { strengths throws(LibraryRefusal) in
            try await library.save(pulses: strengths)
        }
        volume = Self.volume(in: defaults) ?? 100
        output.volume = volume
        pulses.onSaved = { [weak self] in self?.haveSaved($0) }
        pulses.onNotSaved = { [weak self] in self?.haveNotSaved($0) }
        output.onProgress = { [weak self] in self?.progress() }
        output.onGone = { [weak self] in self?.pause() }
        ending = Task { [weak self] in
            while !Task.isCancelled, let end = self?.sitting.end {
                await time.sleep(end, .seconds(1))
                self?.count()
            }
        }
    }

    isolated deinit {
        ending?.cancel()
        watching?.cancel()
    }

    /// Reads the library, and from then on again whenever the other app has written to it.
    public func load() async {
        guard watching == nil else { return }
        watching = Task { [weak self, time] in
            while !Task.isCancelled {
                await time.sleep(time.now() + Self.interval, .seconds(1))
                await self?.look()
            }
        }
        await look()
        isLoaded = true
    }

    // MARK: What the buttons do

    public func play() {
        guard track != nil else { return }
        progress()
        output.press()
        goOn()
    }

    /// It plays, unless something has paused it since the last press of Play.
    private func goOn() {
        guard track != nil, output.isWanted else { return }
        isPlaying = true
        isBroken = false
        hasPlayed = true
        cannot = []
        if part != nil { sound() }
        arrange()
    }

    public func pause() {
        isPlaying = false
        output.pause()
        keepPlace()
    }

    /// Paused and silent when it returns, for the Mac is about to sleep.
    func pauseAtOnce() {
        isPlaying = false
        output.pauseAtOnce()
        keepPlace()
    }

    // Without a track there is nothing to skip, though there may be a history.
    public func next() {
        guard track != nil else { return }
        follow { order.forward() }
    }

    public func previous() {
        guard track != nil else { return }
        follow { order.back() }
    }

    /// The current track goes on from this place, in seconds from its start. Paused it stays so. A place
    /// before its start or too near its end is held to the track: wherever a track begins, it has room
    /// for its two fades.
    public func seek(to place: Double) {
        guard track != nil else { return }
        follow {
            // The next track may have begun just now: the place is one in that.
            guard let track else { return }
            // Taken before it has a new turn: the library, which may refuse just now, is not asked again.
            let beats = beatsOfCurrent
            order.again()
            let place = max(0, min(place, track.length - Self.seconds(Voice.shortest)))
            midway = order.current.map { ($0, place, Self.seek) }
            if let beats, let turn = order.current { opening(of: turn, with: beats) }
        }
        keepPlace()
    }

    /// Plays this one now, from its start, also when it is not in the selection. After it the selection
    /// goes on, with the track that was the next one before.
    public func play(_ id: String) {
        guard library.tracks.contains(where: { $0.id == id }) else { return }
        follow { order.put(id) }
        play()
    }

    /// It goes on with another track of the new selection, unless the one that plays is the only one
    /// there. When there is none at all that one plays to its end.
    public func choose(_ selection: Selection) {
        guard hasSelection, selection != self.selection else { return }
        follow {
            self.selection = selection
            fillOrder()
            let isAlone = order.tracks.allSatisfy { $0 == order.current?.track }
            if !isAlone { order.forward() }
        }
        selections.save(selection)
    }

    /// It shows at once, and shows again what the library has when it could not be saved.
    public func setLiked(_ isLiked: Bool, of id: String) {
        guard let track = shown(id), track.isLiked != isLiked else { return }
        forgetNotSaved(of: id)
        let isSaving = likes[id] != nil
        likes[id] = isLiked
        showLibrary()
        if !isSaving { Task { await saveLike(of: id) } }
    }

    /// The track is not played again. If it is the current one, it fades out into the next.
    public func notForMe(_ id: String) {
        guard known[id] != nil, !leaving.contains(id) else { return }
        forgetNotSaved(of: id)
        let wasPlaying = isPlaying
        leaving.insert(id)
        follow { order.remove(id) }
        showLibrary()
        Task { await saveNotForMe(id, wasPlaying: wasPlaying) }
    }

    /// Whoever was told has seen it.
    public func forgetNotSaved(of id: String) { tracksNotSaved.removeAll { $0.id == id } }

    /// For every track of the mood that the current one has. It is heard at once, and is again as the
    /// library has it when it could not be saved.
    public func setPulse(_ pulse: PulseStrength) {
        guard let track else { return }
        strengths[track.mood] = pulse
        showLibrary()
        pulses.save(strengths)
    }

    public func setVolume(_ volume: Double) {
        self.volume = volume
        output.volume = volume
        defaults.set(volume, forKey: Self.volumeKey)
    }

    private static let volumeKey = "volume"

    // MARK: Where it was, for the next time that the app is opened

    private static let placeKey = "place"
    private static let (trackOfPlace, secondsOfPlace) = ("track", "seconds")

    /// Before the app ends, and now and then while it plays: it may be ended by force.
    public func keepPlace() {
        kept = output.sounded
        guard let current = order.current else { return }
        let place: [String: Any] = [
            Self.trackOfPlace: current.track, Self.secondsOfPlace: self.place,
        ]
        defaults.set(place, forKey: Self.placeKey)
    }

    /// The track that was there last is the first one, paused where it was: if it is still in the library
    /// and in the selection, which the other app may have changed, and is not as good as over.
    private func goBackToPlace() {
        let place = defaults.dictionary(forKey: Self.placeKey)
        guard order.current == nil, let id = place?[Self.trackOfPlace] as? String,
            let seconds = place?[Self.secondsOfPlace] as? Double, seconds >= 0,
            let track = stored.tracks.first(where: { $0.id == id }), selection.contains(track),
            seconds < track.length - Self.seconds(Self.keeping)
        else { return }
        order.begin(with: id)
        midway = order.current.map { ($0, seconds, Self.press) }
    }

    /// Where in its track this turn begins, in seconds.
    private func start(of turn: Turn) -> Double {
        guard let midway, midway.turn == turn else { return 0 }
        return midway.place
    }

    /// Over so many frames this turn comes, when it comes by a press.
    private func fade(into turn: Turn) -> Int {
        guard let midway, midway.turn == turn else { return Self.press }
        return midway.fade
    }

    /// Nil when there is none, or something else.
    private static func volume(in defaults: UserDefaults) -> Double? {
        let kept = defaults.object(forKey: volumeKey)
        // From the command line comes a text.
        guard let volume = kept as? Double ?? (kept as? String).flatMap(Double.init),
            (0...100).contains(volume)
        else { return nil }
        return volume
    }

    // MARK: What is saved. The music goes on, whether it can be or not.

    /// Of one track there is one save at a time, so that quick changes cannot overtake each other on
    /// their way, and the last one counts.
    private func saveLike(of id: String) async {
        while let isLiked = likes[id], isLiked != known[id]?.isLiked {
            do {
                let isThere = try await file.save(liked: isLiked, of: id)
                saves += 1
                known[id]?.isLiked = isLiked
                // As the library has it now: taking the like back leaves it heard.
                if isLiked { known[id]?.isHeard = true }
                if !isThere { await look() }
            } catch {
                if error == .trackIsGone { await look() }
                guard likes[id] == isLiked else { continue }
                tell(error, of: id)
                break
            }
        }
        likes[id] = nil
        showLibrary()
    }

    private func saveNotForMe(_ id: String, wasPlaying: Bool) async {
        var refusal: LibraryRefusal?
        do {
            try await file.saveNotForMe(id)
            saves += 1
        } catch .trackIsGone {
            await look()  // and that it is gone is what was wanted
        } catch {
            refusal = error
        }
        leaving.remove(id)
        guard let refusal else {
            stored.tracks.removeAll { $0.id == id }
            return
        }
        tell(refusal, of: id)
        let hadNone = track == nil
        showLibrary()
        // It was the only one, and the music has stopped without it.
        if hadNone, wasPlaying { goOn() }
    }

    private func haveSaved(_ saved: [String: PulseStrength]) {
        saves += 1
        for (mood, pulse) in saved {
            stored.pulses[mood] = pulse
            if strengths[mood] == pulse { strengths[mood] = nil }
        }
    }

    /// As a like that could not be saved, and as the web app does it: the moods are again as the library
    /// has them, but for those that were set anew since. Only these are in the save that waits: a mood
    /// that was set again to what was refused is not sent a second time.
    private func haveNotSaved(_ refused: [String: PulseStrength]) {
        for (mood, pulse) in refused where strengths[mood] == pulse { strengths[mood] = nil }
        showLibrary()
        if strengths.isEmpty { pulses.forget() } else { pulses.save(strengths) }
    }

    private func tell(_ why: LibraryRefusal, of id: String) {
        forgetNotSaved(of: id)  // it may be told already, of the other of the two
        tracksNotSaved.append(Unsaved(id: id, name: known[id]?.name ?? id, why: why))
    }

    /// Whether something that was pressed is not saved yet.
    public var isSaving: Bool {
        !likes.isEmpty || !leaving.isEmpty || selections.isSaving || pulses.isSaving
    }

    /// Returns once all that was pressed is saved, or could not be: before the app ends.
    public func saved() async {
        for await isSaving in Observations({ self.isSaving }) where !isSaving { return }
    }

    // MARK: What the library has

    /// Reads it if anybody else has written to it, or if it could not be read before. The sound goes on.
    private func look() async {
        if isLooking { return }
        isLooking = true
        var refusal: LibraryRefusal?
        defer {
            isLooking = false
            looks += 1
            unusable = refusal
            showRefusal()
        }
        do {
            guard try await file.hasChanged() else { return }
            var before: Int
            var read: (library: Library, selection: Selection?)
            repeat {
                before = saves
                read = try await file.contents()
            } while before != saves
            let isFirst = read.selection != nil && !hasSelection
            if let selection = read.selection, isFirst {
                hasSelection = true
                self.selection = read.library.existing(selection)
            }
            let pulses = stored.pulses
            stored = read.library
            // A mood may have gone, and what plays goes on as it was.
            stored.pulses.merge(pulses) { now, _ in now }
            for track in stored.tracks { known[track.id] = track }
            if isFirst { goBackToPlace() }
            showLibrary()
            // The other app may have put them right, or taken the track away.
            for id in badBeats {
                if let track = stored.tracks.first(where: { $0.id == id }) {
                    _ = await beats(of: track)
                } else {
                    badBeats.removeAll { $0 == id }
                }
            }
        } catch {
            refusal = error
            if error.isOfNoLibrary { empty() }
        }
    }

    /// The library is not there any more. What plays does so to its end, and no other track follows.
    private func empty() {
        guard !stored.tracks.isEmpty else { return }
        stored.tracks = []
        showLibrary()
    }

    /// The library goes before one track of it.
    private func showRefusal() {
        let refusal = unusable ?? badBeats.first.map { .badBeats(of: known[$0]?.name ?? $0) }
        if self.refusal != refusal { self.refusal = refusal }
    }

    /// Reads the beats of a track, now that it is to play. Nil when they are no list of numbers: the track
    /// is left out, and that is told until they are one. When the library cannot be used now, which `look`
    /// tells, a track that is not left out already has none, and pulses evenly.
    private func beats(of track: Track) async -> [Double]? {
        do {
            let beats = try await file.beats(of: track)
            badBeats.removeAll { $0 == track.id }
            showRefusal()
            return beats
        } catch .badBeats {
            if !badBeats.contains(track.id) { badBeats.append(track.id) }
            showRefusal()
            return nil
        } catch {
            return badBeats.contains(track.id) ? nil : []
        }
    }

    /// The beats of the current track, if it is open: it sounds or is paused, or waits for Play at the
    /// place that it was moved to. Those of no other track are kept. Nil also when it has none: the
    /// library may have refused them, and is asked again.
    private var beatsOfCurrent: [Double]? {
        guard let current = order.current else { return nil }
        if let part, part.turn.track == current.track, !part.voice.beats.isEmpty {
            return part.voice.beats
        }
        if case .ready(let voice) = openings[current], !voice.beats.isEmpty { return voice.beats }
        return nil
    }

    /// With what was set here and is not saved yet.
    private func shown(_ id: String) -> Track? {
        var track = known[id]
        if let isLiked = likes[id] { track?.isLiked = isLiked }
        return track
    }

    private func pulse(of track: Track) -> PulseStrength { library.pulses[track.mood] ?? .medium }

    /// Called after every change of what is known of the tracks and the moods. The sound goes on, also
    /// when the selection has one more now, or one less.
    private func showLibrary() {
        var library = stored
        library.tracks = stored.tracks.filter { !leaving.contains($0.id) }
            .compactMap { shown($0.id) }
        library.pulses.merge(strengths) { $1 }
        if library != self.library { self.library = library }
        setPulses()
        follow {
            fillOrder()
            if order.current == nil { order.forward() }  // nothing matched until now
        }
    }

    /// Two tracks that fade into each other may be of two moods.
    private func setPulses() {
        for (track, voice) in voices { known[track].map { voice.voice?.pulse(pulse(of: $0)) } }
    }

    /// From here on it may be heard.
    private func add(_ voice: Voice, of track: String) {
        voices.removeAll { $0.voice.voice == nil || $0.voice.voice === voice }
        voices.append((track, Weak(voice: voice)))
        setPulses()
    }

    // MARK: The order, and the sound that follows it

    private func fillOrder() {
        order.tracks = library.tracks.filter(selection.contains).map(\.id)
    }

    /// Changes the order, and the sound with it.
    private func follow(_ change: () -> Void) {
        progress()  // the next track may have begun already
        let before = order.current
        change()
        if order.current != before {
            isBroken = false
            if !isPlaying {
                // Play is to start with the new track, not with the rest of the old one.
                takeBackWaiting()
                part = nil
                output.empty()
            }
        }
        cannot = []
        arrange()
    }

    /// Makes the sound follow the order: the current track sounds, and the next one waits for its end. It
    /// is called after every change of either, and picks up from whatever is there. A track that is not
    /// open yet calls it again when it is.
    private func arrange() {
        show()
        var ahead = order.current == nil ? nil : order.next(cannot: cannot)
        if waiting?.turn != ahead || part?.turn != order.current {
            let isCurrent = part?.turn == order.current
            if !takeBackWaiting(), isCurrent {
                // The current track has begun to end just now. It does not begin again.
                order.forward()
                show()
                ahead = order.current == nil ? nil : order.next(cannot: cannot)
            }
        }
        openings = openings.filter { $0.key == order.current || $0.key == ahead }
        guard hasPlayed else { return }

        while part == nil || part?.turn != order.current {
            guard let turn = order.current else { return stop() }
            switch opening(of: turn) {
            case .underway: return
            case .broken:
                cannot.insert(turn.track)
                order.passOver(cannot: cannot)
                show()
            case .ready(let voice):
                guard isPlaying else { return }  // Play comes here again
                openings[turn] = nil
                let fade = fade(into: turn)
                midway = nil
                part = Part(turn: turn, voice: voice)
                add(voice, of: turn.track)
                output.start(voice, fade: fade)
                sound()
            }
        }

        // Without a next one the current one is the last: `progress` sees to it.
        while waiting == nil, let turn = order.next(cannot: cannot) {
            switch opening(of: turn) {
            case .underway: return
            case .broken: cannot.insert(turn.track)
            case .ready(let voice):
                openings[turn] = nil
                waiting = Part(turn: turn, voice: voice)
                add(voice, of: turn.track)
                output.queue(voice, late: Self.press)
            }
        }
    }

    /// How far it is with the first seconds of this track. It begins to read them if nobody has yet,
    /// `with` the beats of the track, or else with those that the library has.
    @discardableResult private func opening(of turn: Turn, with had: [Double]? = nil) -> Opening {
        if let opening = openings[turn] { return opening }
        guard let track = known[turn.track] else { return .broken }
        openings[turn] = .underway
        let place = start(of: turn)
        Task {
            var voice: Voice?
            var beats = had
            if beats == nil { beats = await self.beats(of: track) }
            if let beats { voice = try? await open(track, place, beats) }
            // Or it is not wanted any more.
            guard case .underway = openings[turn] else { return }
            openings[turn] = voice.map(Opening.ready) ?? .broken
            arrange()
        }
        return .underway
    }

    /// Nothing is on its way from the disk. For tests, as is the one below.
    var isOpen: Bool {
        !openings.values.contains { if case .underway = $0 { true } else { false } }
    }

    /// The current track sounds, or is paused, and the next one waits for its end.
    var isReady: Bool {
        guard let part, let waiting else { return false }
        return part.turn == order.current && !waiting.voice.hasStarted
    }

    /// The next track does not wait for the end of the current one any longer. False when it has begun at
    /// this very moment: it is the one that sounds now.
    @discardableResult private func takeBackWaiting() -> Bool {
        guard let waiting else { return true }
        self.waiting = nil
        if output.takeBack(waiting.voice) {
            openings[waiting.turn] = .ready(waiting.voice)
            return true
        }
        part = waiting
        return false
    }

    private func sound() {
        do {
            try output.sound()
        } catch {
            pause()
            isBroken = true
        }
    }

    /// There is no track to go on with, or none can be played. The next press of Play tries them again.
    private func stop() {
        isBroken = !cannot.isEmpty
        order.forward()
        show()
        isPlaying = false
        part = nil
        output.stop(fade: Self.press)
    }

    /// The sound has gone on: another track may have begun with it.
    private func progress() {
        count()
        while let waiting, waiting.voice.hasStarted {
            part = waiting
            self.waiting = nil
            order.forward()
            show(fade: waiting.voice.fadeIn)
            cannot = []
            arrange()
        }
        // The next one is late, or there is none.
        if let part, part.voice.isOver, waiting == nil {
            self.part = nil
            guard part.turn == order.current else { return }
            order.forward()
            cannot = []
            arrange()
        }
    }

    /// `fade` is the one with which the current track comes, in frames. It counts only when that is
    /// another one than before.
    private func show(fade: Int = Player.press) {
        let current = order.current.flatMap { shown($0.track) }
        if current?.id != track?.id { self.fade = Self.seconds(fade) }
        if current != track { track = current }
        hasPrevious = order.hasPrevious
    }

    private static func seconds(_ frames: Int) -> Double { Double(frames) / Sound.rate }

    // MARK: The session clock

    /// Counts what sounded since the last call. Called late it counts no less.
    private func count() {
        let sounded = output.sounded
        let sound = Duration.seconds(Self.seconds(sounded - counted))
        counted = sounded
        let now = time.now()
        if sitting.isOver(at: now, after: sound) {
            order.forget()
            show()
        }
        sitting.goOn(at: now, after: sound)
        if played != sitting.seconds { played = sitting.seconds }
        if sounded - kept >= Self.keeping { keepPlace() }
    }
}
