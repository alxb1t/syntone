import Foundation

/// The pulse of one turn of a track, by the rule of `docs/pulse.md`, which says why. The web app has
/// the same one in `web/src/player/pulse.ts`.
///
/// It is made ready before the track plays, in plain memory, and belongs to the audio thread from
/// then on.
struct Pulse: ~Copyable {
    /// Pulses a second, where no beat bends it.
    private static let rate = 16.0

    /// From one beat to the next the pulses are even.
    private struct Stretch {
        /// The beat that they are counted from, in seconds.
        let beat: Double
        /// Pulses a second.
        let rate: Double
    }

    /// The first is the one before the first beat; then comes one from each beat on.
    private let stretches: UnsafeMutableBufferPointer<Stretch>
    /// The one that plays. It only goes forward, as the track does, so to find it is one comparison.
    private var current = 0

    /// `beats` are in seconds, and rise.
    init(beats: [Double]) {
        stretches = .allocate(capacity: beats.count + 1)
        stretches.initializeElement(
            at: 0, to: Stretch(beat: beats.first ?? 0, rate: Self.rate))
        for (i, beat) in beats.enumerated() {
            var rate = Self.rate
            if i + 1 < beats.count {
                let gap = beats[i + 1] - beat
                rate = max(1, (Self.rate * gap).rounded(.toNearestOrAwayFromZero)) / gap
            }
            stretches.initializeElement(at: i + 1, to: Stretch(beat: beat, rate: rate))
        }
    }

    deinit { stretches.deallocate() }

    /// What a sample at `time` in the track is multiplied by. `time` is never before that of the last
    /// call.
    @_noLocks
    mutating func gain(at time: Double, depth: Double) -> Double {
        while current + 1 < stretches.count, stretches[current + 1].beat <= time { current += 1 }
        let turns = stretches[current].rate * (time - stretches[current].beat)
        return 1 - depth * (1 - cos(2 * .pi * turns)) / 2
    }
}
