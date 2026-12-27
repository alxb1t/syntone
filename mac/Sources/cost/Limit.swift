import Foundation

/// What is measured, each for as long as the others.
enum Scene: String, CaseIterable {
    case closed = "playing, window closed"
    case seen = "playing, window seen"
    /// Only where the windows of other apps cover it wholly. Else none of its pieces is measured.
    case covered = "playing, window covered"
    case paused = "paused, window seen"

    /// Whether it is this one while macOS and the player say so.
    func isSo(isSeen: Bool, isPlaying: Bool) -> Bool {
        isSeen == (self == .seen || self == .paused) && isPlaying == (self != .paused)
    }
}

/// What the app may take of one core of the processor, in %: iteration 8 set it from a first measurement.
enum Limit {
    static let playing = 5.0
    static let paused = 0.5
    /// So much more with its window seen than with it closed.
    static let window = 0.5

    /// Of the pieces of a state so many are to be measured, or its mean says nothing of the whole time.
    static let enough = 0.75

    /// What is above it, in words, of the pieces of each scene in the order of the time: nil for one that could
    /// not be measured. The mean counts, and the last quarter by itself too: with the time it may not become more.
    static func faults(in pieces: [Scene: [Double?]]) -> [String] {
        var faults: [String] = []
        let inTheEnd = " in the last quarter"
        for scene in Scene.allCases {
            let pieces = pieces[scene, default: []]
            let limit = scene == .paused ? paused : playing
            let end = lastQuarter(of: pieces)
            if let few = few(pieces) ?? few(end, inTheEnd), scene != .covered {
                faults.append("\(scene.rawValue): \(few)")
            } else if let much = above(limit, mean(pieces)) ?? above(limit, mean(end), inTheEnd) {
                faults.append("\(scene.rawValue): \(much)")
            }
        }
        let (closed, seen) = (pieces[.closed, default: []], pieces[.seen, default: []])
        let more = " more than closed"
        if let much = above(window, difference(seen, closed), more)
            ?? above(
                window, difference(lastQuarter(of: seen), lastQuarter(of: closed)), more + inTheEnd)
        {
            faults.append("the window seen: \(much)")
        }
        return faults
    }

    private static func lastQuarter(of pieces: [Double?]) -> [Double?] {
        Array(pieces.suffix((pieces.count + 3) / 4))
    }

    /// Of their means. Nil when one of them was not measured.
    private static func difference(_ pieces: [Double?], _ others: [Double?]) -> Double? {
        guard let mean = mean(pieces), let other = Self.mean(others) else { return nil }
        return mean - other
    }

    /// Of those that were measured. Nil when none was.
    static func mean(_ pieces: [Double?]) -> Double? {
        let measured = pieces.compactMap(\.self)
        return measured.isEmpty ? nil : measured.reduce(0, +) / Double(measured.count)
    }

    /// Nil when enough of them were measured.
    private static func few(_ pieces: [Double?], _ what: String = "") -> String? {
        let measured = pieces.count { $0 != nil }
        if measured == 0 { return "it was not measured\(what)" }
        guard Double(measured) < enough * Double(pieces.count) else { return nil }
        return "only \(measured) of \(pieces.count) pieces\(what) were measured"
    }

    /// To a hundredth, as it is told.
    private static func above(_ limit: Double, _ value: Double?, _ what: String = "") -> String? {
        guard let value, (value * 100).rounded() > (limit * 100).rounded() else { return nil }
        return String(format: "%.2f %%\(what), and at most %g %%", value, limit)
    }
}
