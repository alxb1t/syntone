/// A track that can be played: measured, and not *not for me*.
public struct Track: Identifiable, Equatable, Sendable {
    /// It never changes, and names the audio file.
    public let id: String
    /// The one on screen.
    public let name: String
    public let category: String
    public let mood: String
    public internal(set) var isLiked: Bool
    /// In seconds.
    public let length: Double
    /// In LUFS. Nil for silence.
    public let loudness: Double?
    /// In beats a minute. Nil when no beat was found.
    public let tempo: Double?
    /// Every beat, in seconds from the start of the audio, rising.
    public let beats: [Double]
}
