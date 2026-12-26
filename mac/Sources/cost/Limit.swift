import Foundation

/// What is measured, each for as long as the others.
enum Scene: String, CaseIterable {
    case closed = "playing, window closed"
    case seen = "playing, window seen"
    /// Only where the windows of other apps cover it wholly. Else it has no pieces.
    case covered = "playing, window covered"
    case paused = "paused, window seen"
}

/// What the app may take of one core of the processor, in %: iteration 8 set it from a first measurement.
enum Limit {
    static let playing = 5.0
    static let paused = 0.5
    /// So much more with its window seen than with it closed.
    static let window = 0.5

    /// What is above it, in words, of the pieces of each scene in the order in which they were measured. The
    /// mean counts, and the last quarter by itself too: with the time it may not become more.
    static func faults(in pieces: [Scene: [Double]]) -> [String] {
        var faults: [String] = []
        for scene in Scene.allCases {
            let pieces = pieces[scene, default: []]
            let limit = scene == .paused ? paused : playing
            if pieces.isEmpty {
                if scene != .covered { faults.append("\(scene.rawValue): it was not measured") }
            } else if let much = above(limit, mean(pieces)) {
                faults.append("\(scene.rawValue): \(much)")
            } else if let much = above(
                limit, mean(pieces.suffix((pieces.count + 3) / 4)), " in the last quarter")
            {
                faults.append("\(scene.rawValue): \(much)")
            }
        }
        if let closed = pieces[.closed], let seen = pieces[.seen], !closed.isEmpty, !seen.isEmpty,
            let much = above(window, mean(seen) - mean(closed), " more than closed")
        {
            faults.append("the window seen: \(much)")
        }
        return faults
    }

    static func mean(_ pieces: some Collection<Double>) -> Double {
        pieces.reduce(0, +) / Double(pieces.count)
    }

    /// To a hundredth, as it is told.
    private static func above(_ limit: Double, _ value: Double, _ what: String = "") -> String? {
        guard (value * 100).rounded() > (limit * 100).rounded() else { return nil }
        return String(format: "%.2f %%\(what), and at most %g %%", value, limit)
    }
}
