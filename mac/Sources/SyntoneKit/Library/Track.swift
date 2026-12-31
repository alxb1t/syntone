/// A track that can be played: measured, and not *not for me*.
public struct Track: Identifiable, Equatable, Sendable {
    /// It never changes, and names the audio file.
    public let id: String
    /// The one on screen.
    public let name: String
    public let category: String
    public let mood: String
    public internal(set) var isLiked: Bool
    /// Whether it was judged once: `heard` of `docs/library.md`. Listening does not count.
    public internal(set) var isHeard = false
    /// In seconds.
    public let length: Double
    /// In LUFS. Nil for silence.
    public let loudness: Double?
    /// In beats a minute. Nil when no beat was found.
    public let tempo: Double?
    /// Every beat, in seconds from the start of the audio, rising.
    public let beats: [Double]

    /// As the web app's Library marks it: nothing was said of it yet.
    public var isNew: Bool { !isHeard && !isLiked }

    /// Its length, as the web app's Library writes it: `5:00`, `1:02:09`.
    public var clock: String {
        let seconds = Int(length)
        let rest = String(format: "%02d", seconds % 60)
        let hours = seconds / 3600
        return hours > 0
            ? String(format: "%d:%02d:", hours, seconds / 60 % 60) + rest
            : "\(seconds / 60):\(rest)"
    }
}
