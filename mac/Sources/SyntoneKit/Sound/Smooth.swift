import Foundation

/// A value that goes smoothly, sample by sample, to the one it is set to, so that nothing clicks. A
/// change during a change starts from where it is then.
struct Smooth {
    /// Where it is.
    var now: Double
    /// So much of what is left of the way it goes with each sample.
    private let share: Double

    /// `constant` is the time constant, in seconds.
    init(_ now: Double, constant: Double) {
        self.now = now
        share = 1 - exp(-1 / (constant * Sound.rate))
    }

    /// Where it is with the next sample, on its way to `target`.
    @_noLocks
    mutating func next(to target: Double) -> Double {
        now += (target - now) * share
        return now
    }
}
