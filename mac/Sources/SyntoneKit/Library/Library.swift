/// What the music folder holds, as it was read at one moment.
public struct Library: Equatable, Sendable {
    public struct Category: Equatable, Sendable {
        public let name: String
        /// Of the drawn background, in degrees (OKLCH).
        public let hue: Int
    }

    /// When there is none yet.
    static let empty = Library(categories: [], moods: [], pulses: [:], tracks: [])

    /// In their order on screen.
    public let categories: [Category]
    /// From calm to driving.
    public let moods: [String]
    /// How strong the tracks of each mood pulse.
    public internal(set) var pulses: [String: PulseStrength]
    /// Those that can be played, the newest first.
    public internal(set) var tracks: [Track]
    /// The `id`s of those that are not for me. They are there still, and can be brought back in the web app.
    var notForMe: Set<String> = []

    /// Whether there is still anything to say of this track.
    func knows(_ track: String) -> Bool {
        notForMe.contains(track) || tracks.contains { $0.id == track }
    }

    public func count(of selection: Selection) -> Int { tracks.count(where: selection.contains) }

    /// What to offer when nothing matches this selection, only what has tracks: the nearest one with a
    /// mood, when there is one, and the next wider one. `docs/design/spec.md`, section 2, has the rule.
    public func instead(of selection: Selection) -> [Selection] {
        let has = { (selection: Selection) in tracks.contains(where: selection.contains) }
        guard case .tracks(let category, let mood) = selection else {
            return [.everything].filter(has)
        }
        var nearest: Selection?
        if let mood {
            let place = moods.firstIndex(of: mood) ?? 0
            // The moods go from calm to driving, and of two that are as near `min` takes the first.
            nearest =
                moods.enumerated()
                .filter { has(.tracks(category: category, mood: $1)) }
                .min { abs($0.offset - place) < abs($1.offset - place) }
                .map { .tracks(category: category, mood: $0.element) }
                ?? [.tracks(mood: mood)].first(where: has)
        }
        let wider = [.tracks(category: category), .everything].first(where: has)
        return [nearest, wider].compactMap(\.self)
    }

    /// What is left of a saved selection when its category or its mood is gone.
    func existing(_ selection: Selection) -> Selection {
        guard case .tracks(let category, let mood) = selection else { return selection }
        return .tracks(
            category: categories.map(\.name).first { $0 == category },
            mood: moods.first { $0 == mood })
    }
}
