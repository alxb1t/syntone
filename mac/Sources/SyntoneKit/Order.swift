/// One playing of a track. A track that plays again has another turn.
struct Turn: Hashable {
    /// The `id` of the track.
    let track: String
    private let number: Int

    fileprivate init(of track: String, number: Int) {
        self.track = track
        self.number = number
    }
}

/// Which track plays, which before and which after it: a shuffle without repeats until every track has
/// played, then another; and back through all that played in this sitting. The web app has the same
/// rule in `web/src/player/order.ts`.
final class Order {
    /// The turns so far, and those ahead that are already known: the next one, and after going back
    /// some more.
    private var turns: [Turn] = []
    /// The place of the current turn. It is empty at the start, and when there is no track left.
    private var at = 0
    /// Those that had a turn since the last reshuffle, also from other tracks than there are now.
    private var round: Set<String> = []
    /// The last turn that was chosen, while it is still ahead. It is no part of the round before it
    /// has come.
    private var chosen: Turn?
    private var isGoingBack = false
    /// Counts the turns.
    private var count = 0
    private let choose: (Range<Int>) -> Int

    /// `choose` gives one number of those, by chance.
    init(choose: @escaping (Range<Int>) -> Int) {
        self.choose = choose
    }

    /// The `id`s of those that it chooses from.
    ///
    /// The current turn and the history stay as they are when these change. What is ahead stays when it
    /// is among them, also the turns that come again after going back; only the last one, chosen but
    /// never played, may give way to a track that is new.
    var tracks: [String] = [] {
        didSet {
            let those = Set(tracks)
            // One that was chosen to play again, since all had played, has to wait when there are
            // others now that have not.
            let hasOthers = !those.isSubset(of: round)
            let isEarly = chosen.map { hasOthers && round.contains($0.track) } ?? false
            turns = turns.enumerated().filter { i, turn in
                i <= at || those.contains(turn.track) && !(isEarly && turn == chosen)
            }.map(\.element)
        }
    }

    var current: Turn? { turns.indices.contains(at) ? turns[at] : nil }

    var hasPrevious: Bool { at > 0 }

    /// The one after the current one. It stays the same until its turn has come or it cannot be played.
    func next(cannot: Set<String> = []) -> Turn? { turn(at: ahead, cannot: cannot) }

    /// When there is none to go to, none is current.
    func forward() {
        at = ahead
        fillPlace()
    }

    /// This track is the first of all, before any other had a turn.
    func begin(with track: String) {
        precondition(turns.isEmpty)
        count += 1
        turns = [Turn(of: track, number: count)]
        round.insert(track)
    }

    /// This track is the current one now, whether it is among the tracks or not. What was the next one
    /// still is, unless it is this one, and going back leads to the track before. The current one
    /// itself begins a new turn.
    func put(_ track: String) {
        if turns.indices.contains(ahead), turns[ahead].track == track { return forward() }
        // Chosen, but not played yet: it plays now instead.
        if chosen?.track == track { turns.removeAll { $0 == chosen } }
        let isCurrent = current?.track == track
        if !isCurrent { at = ahead }
        count += 1
        turns.replaceSubrange(
            at..<(isCurrent ? at + 1 : at), with: [Turn(of: track, number: count)])
        isGoingBack = false
        round.insert(track)
    }

    /// The current track begins a new turn, to go on from another place. All others stay as they are.
    func again() {
        guard let current else { return }
        count += 1
        turns[at] = Turn(of: current.track, number: count)
    }

    /// False when there is none to go to.
    @discardableResult func back() -> Bool {
        guard hasPrevious else { return false }
        at -= 1
        isGoingBack = true
        return true
    }

    /// A new history begins, with the current turn as its first.
    func forget() {
        turns.removeFirst(at)
        at = 0
    }

    /// The current one is among those that cannot be played: on to another, the way it was going.
    func passOver(cannot: Set<String>) {
        if current != nil { turns.remove(at: at) }
        if !isGoingBack || !back() { fillPlace(cannot: cannot) }
    }

    /// The track is never played again, and going back passes it by. If it is the current one, the next
    /// one is now.
    func remove(_ track: String) {
        at = turns.prefix(at).count { $0.track != track }
        turns.removeAll { $0.track == track }
        tracks.removeAll { $0 == track }
        fillPlace()
    }

    /// The place after the current one, or the empty one of the current one itself.
    private var ahead: Int { current == nil ? at : at + 1 }

    /// The current turn is the one that has its place now. If there is none yet, it is chosen.
    private func fillPlace(cannot: Set<String> = []) {
        isGoingBack = false
        guard let turn = turn(at: at, cannot: cannot), turn == chosen else { return }
        chosen = nil
        // It is chosen a second time only when all have played: here begins the next round.
        if round.contains(turn.track) { round.subtract(tracks) }
        round.insert(turn.track)
    }

    /// The turn at this place, chosen now when it is the first one that is not known.
    private func turn(at place: Int, cannot: Set<String>) -> Turn? {
        while turns.indices.contains(place) {
            let known = turns[place]
            if !cannot.contains(known.track) { return known }
            round.insert(known.track)  // not again before the others
            turns.remove(at: place)
        }
        guard let track = chooseTrack(cannot: cannot) else { return nil }
        count += 1
        let turn = Turn(of: track, number: count)
        chosen = turn
        turns.append(turn)
        return turn
    }

    /// One for the end of the turns.
    private func chooseTrack(cannot: Set<String>) -> String? {
        let able = tracks.filter { !cannot.contains($0) }
        let others = able.filter { $0 != turns.last?.track }
        let from = others.isEmpty ? able : others
        let left = from.filter { !round.contains($0) }
        let those = left.isEmpty ? from : left
        return those.isEmpty ? nil : those[choose(those.indices)]
    }
}
