/// What is played: the Favourites, or the tracks of one category or any with one mood or any. The web
/// app has the same rules in `web/src/player/selection.ts`.
public enum Selection: Hashable, Sendable {
    case favourites
    /// Nil is any.
    case tracks(category: String? = nil, mood: String? = nil)

    public static let everything = Selection.tracks()

    /// `Cinematic · Calm`
    public var label: String {
        guard case .tracks(let category, let mood) = self else { return "Favourites" }
        let words = [category, mood].compactMap(\.self)
        return words.isEmpty ? "Everything" : words.joined(separator: " · ")
    }

    public func contains(_ track: Track) -> Bool {
        guard case .tracks(let category, let mood) = self else { return track.isLiked }
        return (category == nil || track.category == category)
            && (mood == nil || track.mood == mood)
    }
}
