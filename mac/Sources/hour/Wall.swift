/// The sound that was asked for beside the clock on the wall: a loudspeaker that asks for none is a hole
/// that nobody counts. All of the times are in seconds.
struct Wall {
    /// The loudspeakers play without a break that was asked for, or that they made themselves.
    struct Stretch {
        /// When they asked for the first time.
        let from: Double
        /// Up to when the sound lasts that they asked for last.
        let to: Double
        /// So much sound they asked for in between.
        let asked: Double
    }

    /// So long it was to play.
    private(set) var lasted = 0.0
    private(set) var asked = 0.0

    /// It was to go on up to `pause`, when that was pressed. The loudspeakers ask for a little more.
    mutating func add(_ stretch: Stretch, until pause: Double?) {
        lasted += max(stretch.to, pause ?? stretch.to) - stretch.from
        asked += stretch.asked
    }

    var missing: Double { lasted - asked }

    /// They ask for a piece at a time, and by a clock of their own. The one in a MacBook goes with that of
    /// the Mac: not 0.01 s were missing in 12 minutes. That of headphones may be a ten-thousandth off.
    var isWhole: Bool { abs(missing) <= 0.1 + 0.0001 * lasted }
}
