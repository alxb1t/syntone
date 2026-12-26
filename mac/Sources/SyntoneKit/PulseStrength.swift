/// How strong the pulse is. The names are those on screen and in the library.
public enum PulseStrength: String, CaseIterable, Sendable {
    case off = "Off"
    case low = "Low"
    case medium = "Medium"
    case high = "High"

    /// How far the gain dips between two pulses.
    var depth: Double {
        switch self {
        case .off: 0
        case .low: 0.30
        case .medium: 0.50
        case .high: 0.75
        }
    }
}
