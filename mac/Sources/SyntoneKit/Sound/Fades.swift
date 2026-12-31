import Foundation

/// How one turn of a track comes and goes. It belongs to the audio thread once the track is on the
/// stage.
///
/// A fade is counted in frames of the track itself, so it stands still with the track while the player
/// is paused. Fades that are there at once multiply: one that begins during another starts from the
/// level of that moment, and nothing jumps.
struct Fades {
    /// At the end of a track, in frames: 4 seconds. The next track starts there.
    static let atEnd = 192_000

    /// From one place in the track on, for so many frames.
    private struct Way {
        let from: Int
        let length: Int

        var end: Int {
            @_noLocks get { from + length }
        }

        /// From 0 to a quarter of a turn. A track that comes takes the sine of it and one that goes the
        /// cosine, so two of them are as loud together as each alone: their powers add up to 1.
        @_noLocks
        func angle(at place: Int) -> Double {
            if place < from { return 0 }
            return place < end ? .pi / 2 * Double(place - from) / Double(length) : .pi / 2
        }
    }

    private var coming = Way(from: 0, length: 0)
    private var ending: Way
    /// Because of another track.
    private var leaving: Way?
    /// Quicker than it was leaving already.
    private var hurrying: Way?

    /// Of a track with so many frames.
    init(length: Int) {
        ending = Self.ending(length)
    }

    /// A short track has less time than 4 seconds: one fade is over before the other starts.
    @_noLocks
    private static func ending(_ end: Int) -> Way {
        let length = min(atEnd, end / 2)
        return Way(from: end - length, length: length)
    }

    /// It comes in, over at most so many frames from `place` on. Gives how many it takes.
    @_noLocks
    mutating func come(in frames: Int, from place: Int) -> Int {
        coming = Way(from: place, length: min(frames, (ending.end - place) / 2))
        return coming.length
    }

    /// The track ends there, which is sooner than its file said, and it is at `place` now.
    @_noLocks
    mutating func end(at end: Int, from place: Int) {
        guard end < ending.end else { return }
        let sooner = Self.ending(end)
        let from = min(ending.from, max(sooner.from, place))
        ending = Way(from: from, length: max(0, end - from))
    }

    /// It goes, over at most so many frames from `place` on.
    @_noLocks
    mutating func leave(in frames: Int, from place: Int) {
        guard place + frames < stop else { return }
        let way = Way(from: place, length: frames)
        if leaving == nil { leaving = way } else if hurrying == nil { hurrying = way }
    }

    /// The place from which on nothing is heard of it.
    var stop: Int {
        @_noLocks get {
            min(ending.end, min(leaving?.end ?? .max, hurrying?.end ?? .max))
        }
    }

    /// The place at which the fade at its end begins.
    var endsFrom: Int {
        @_noLocks get { ending.from }
    }

    /// In frames.
    var atItsEnd: Int {
        @_noLocks get { ending.length }
    }

    /// What the sample at this place is multiplied by.
    @_noLocks
    func gain(at place: Int) -> Double {
        var gain = 1.0
        if place < coming.end { gain *= sin(coming.angle(at: place)) }
        if place >= ending.from { gain *= cos(ending.angle(at: place)) }
        if let leaving { gain *= cos(leaving.angle(at: place)) }
        if let hurrying { gain *= cos(hurrying.angle(at: place)) }
        return gain
    }
}
