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

    /// Where the sound went at the last start of the engine.
    private(set) var way: Way?
    /// Play was pressed, and the engine has not started since.
    private var isPressed = false
    /// When Pause was pressed, by the clock of the Mac, until the engine starts again.
    private var pausedAt: Double?

    mutating func play() { isPressed = true }

    /// When the loudspeakers are others already the app may have stopped the engine for that, and waits a
    /// moment before it goes on: the stretch ends with its last sound then.
    mutating func pause(at time: Double, on now: Way?) { pausedAt = now == way ? time : nil }

    /// The engine is about to start: after a press of Play, or because the loudspeakers are others now, or
    /// have another rate. That ends the stretch before. False when there was no reason: the stretch goes on
    /// then, and the wait for the engine counts as sound that is missing.
    mutating func start(on now: Way?, after stretch: Stretch?) -> Bool {
        defer { (way, isPressed, pausedAt) = (now, false, nil) }
        // Without one since the last start it is only tried again.
        guard let stretch else { return true }
        guard isPressed || now != way else { return false }
        end(stretch)
        return true
    }

    /// It was to go on up to the press of Pause. The loudspeakers ask for a little more.
    mutating func end(_ stretch: Stretch) {
        lasted += max(stretch.to, pausedAt ?? stretch.to) - stretch.from
        asked += stretch.asked
    }

    var missing: Double { lasted - asked }

    /// They ask for a piece at a time, and by a clock of their own. The one in a MacBook goes with that of
    /// the Mac: not 0.01 s were missing in 12 minutes. That of headphones may be a ten-thousandth off.
    var isWhole: Bool { abs(missing) <= 0.1 + 0.0001 * lasted }
}
