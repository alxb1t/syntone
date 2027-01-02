/// Why the library cannot be used. The file was left as it is.
public enum LibraryRefusal: Error, Equatable {
    /// It has this schema version, and not the one that this app was written for.
    case otherVersion(Int)
    case notALibrary
    /// No library is in this folder, given by its path: the folder is gone, or the file, or that is empty.
    case noLibrary(in: String)
    /// What the system says about it.
    case unreadable(String)
    /// The same, of a write. Nothing of it was written.
    case unwritable(String)
    /// Something was to be said of a track that the server has deleted.
    case trackIsGone
    /// The beats of the track with this name are no list of numbers. It is left out, and the others play.
    case badBeats(of: String)

    public var isOfNoLibrary: Bool { if case .noLibrary = self { true } else { false } }

    /// For the operator.
    public var message: String {
        switch self {
        case .otherVersion(let version) where version > LibraryFile.version:
            "The library was made by a newer Syntone: it is at version \(version), and this app "
                + "knows version \(LibraryFile.version). Update this app."
        case .otherVersion(let version):
            "The library is at version \(version), and this app needs version "
                + "\(LibraryFile.version). Start the web app once: it upgrades the library."
        case .notALibrary:
            "The file syntone.db is not a Syntone library."
        case .noLibrary(let folder):
            "There is no library in \(folder)."
        case .unreadable(let why):
            "The library cannot be read: \(why)."
        case .unwritable(let why):
            "The library cannot be written: \(why)."
        case .trackIsGone:
            "The track was deleted."
        case .badBeats(let name):
            "\(name) cannot be played: its beats in the library are no list of numbers."
        }
    }
}
