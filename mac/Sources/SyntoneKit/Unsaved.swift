/// A track of which the last like, or *not for me*, could not be saved. It is again as the library has it.
public struct Unsaved: Identifiable, Equatable, Sendable {
    /// That of the track.
    public let id: String
    /// That of the track too.
    public let name: String
    public let why: LibraryRefusal
}
