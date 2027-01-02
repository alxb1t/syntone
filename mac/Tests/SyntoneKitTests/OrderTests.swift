import Testing

@testable import SyntoneKit

/// Chance that comes out the same in every run.
func chance(_ seed: Int) -> (Range<Int>) -> Int {
    var state = seed
    return { places in
        state = (state * 16_807) % 2_147_483_647
        return places.lowerBound + state % places.count
    }
}

/// `docs/order.test-vector.json`: what is done to the order, one step after the other, and how it is then.
struct OrderVector: Decodable {
    struct Case: Decodable, CustomTestStringConvertible {
        let name: String
        let steps: [Step]
        var testDescription: String { name }
    }

    struct Step: Decodable {
        enum Kind: String, Decodable {
            case tracks, next, forward, back, put, passOver, remove, putBack, forget
        }
        let `do`: Kind
        let track: String?
        let tracks: [String]?
        let cannot: Set<String>?
        /// What chance was asked, and what it gave: the place, of how many.
        let chance: [[Int]]?
        /// The names of turns, such as `b2`.
        let next, current: String?
        let hasPrevious: Bool
    }

    let cases: [Case]

    static let page: Self = sharedNumbers("order")
}

/// The cases that both apps are held to, and what holds whatever chance gives, as in
/// `web/src/player/order.test.ts`.
@Suite struct OrderTests {
    @Test(arguments: OrderVector.page.cases)
    func theOrderIsTheOneOfThePage(given: OrderVector.Case) throws {
        var chance: [[Int]] = []
        let order = Order { places in
            guard !chance.isEmpty else {
                Issue.record("chance is asked once too often")
                return places.lowerBound
            }
            let asked = chance.removeFirst()
            #expect(places.count == asked[1], "so many to choose from")
            return min(places.lowerBound + asked[0], places.upperBound - 1)
        }
        /// `b2` is the same turn wherever it stands, and no other is.
        var turns: [String: Turn] = [:]
        func expect(_ turn: Turn?, is name: String?, _ step: Comment) {
            #expect(turn?.track == name.map { String($0.prefix(1)) }, step)
            guard let turn, let name else { return }
            if let known = turns[name] {
                #expect(turn == known, step)
            } else {
                #expect(!turns.values.contains(turn), step)
                turns[name] = turn
            }
        }

        for (i, step) in given.steps.enumerated() {
            let which: Comment = "step \(i + 1), \(step.do.rawValue)"
            let (cannot, hadPrevious) = (step.cannot ?? [], order.hasPrevious)
            chance = step.chance ?? []
            switch step.do {
            case .tracks: order.tracks = try #require(step.tracks)
            case .next: expect(order.next(cannot: cannot), is: step.next, which)
            case .forward: order.forward()
            case .back: #expect(order.back() == hadPrevious, which)
            case .put: order.put(try #require(step.track))
            case .passOver: order.passOver(cannot: cannot)
            case .remove: order.remove(try #require(step.track))
            case .putBack: order.putBack(try #require(step.track))
            case .forget: order.forget()
            }
            #expect(chance.isEmpty, which)
            expect(order.current, is: step.current, which)
            #expect(order.hasPrevious == step.hasPrevious, which)
        }
    }

    // MARK: Whatever chance gives

    let all = ["a", "b", "c", "d", "e"]
    let seeds = 1...50

    private func order(_ tracks: [String], seed: Int = 1) -> Order {
        let order = Order(choose: chance(seed))
        order.tracks = tracks
        return order
    }

    /// The next `count` tracks.
    private func go(_ order: Order, _ count: Int) -> [String?] {
        (0..<count).map { _ in
            order.forward()
            return order.current?.track
        }
    }

    private func sorted(_ tracks: [String?]) -> [String] { tracks.map { $0 ?? "none" }.sorted() }

    @Test func everyTrackPlaysOnceBeforeOnePlaysAgainRoundAfterRound() {
        for seed in seeds {
            let order = order(all, seed: seed)
            for _ in 0..<4 { #expect(sorted(go(order, all.count)) == all) }
        }
    }

    @Test func theRoundsDiffer() {
        let order = order(all)
        #expect(Set(seeds.map { _ in go(order, all.count) }).count > 20)
    }

    @Test func noTrackPlaysTwiceInARowAcrossTheRoundsNeither() {
        for seed in seeds {
            let order = order(["a", "b", "c"], seed: seed)
            let played = go(order, 30)
            #expect(zip(played, played.dropFirst()).allSatisfy { $0 != $1 })
        }
    }

    @Test func theCurrentTrackBeginsANewTurnAndAllOthersStay() {
        let order = order(all)
        order.again()
        #expect(order.current == nil)

        order.forward()
        let first = order.current
        order.forward()
        let (second, next) = (order.current, order.next())
        order.again()
        #expect(order.current?.track == second?.track)
        #expect(order.current != second)
        #expect(order.next() == next)
        order.back()
        #expect(order.current == first)
        #expect(sorted(go(order, all.count - 1)) == all.filter { $0 != first?.track })
    }

    @Test func oneThatCouldNotBePlayedAsTheNextOneIsTriedAgainOnlyInTheNextRound() throws {
        for seed in seeds {
            let order = order(all, seed: seed)
            order.forward()
            let first = order.current?.track
            let cannot = try #require(order.next()).track
            _ = order.next(cannot: [cannot])
            #expect(sorted([first] + go(order, 3) + [cannot]) == all)
        }
    }

    @Test func aTrackIsNotPlayedAgainUntilAllOthersHaveWhicheverWereChosenBetween() {
        for seed in seeds {
            let order = order(all, seed: seed)
            let before = go(order, 2).compactMap(\.self)
            // A choice of which some have played: first come the others. Then it goes round and round.
            let other = all.first { !before.contains($0) }!
            order.tracks = [before[0], other]
            #expect(go(order, 1) == [other])
            _ = go(order, 4)
            // Back to all: the one that was not among these has not been forgotten.
            order.tracks = all
            #expect(!go(order, 2).contains(before[1]))
        }
    }

    @Test func alsoWhenTheNextOneIsAlwaysKnownBeforeItsTurnAsInThePlayer() {
        let all = all + ["f", "g", "h", "i", "j"]
        let some = ["a", "b", "c"]
        for seed in seeds {
            for before in 1...8 {
                let order = order(all, seed: seed)
                var played: [String?] = []
                func play() {
                    order.forward()
                    played.append(order.current?.track)
                    _ = order.next()
                }
                while played.count < before { play() }
                order.tracks = some
                let left = some.count { !played.contains($0) }
                for _ in 0..<min(left, 1 + seed % 3) { play() }
                order.tracks = all
                while played.count < all.count { play() }
                #expect(sorted(played) == all, "seed \(seed), \(before) before")
            }
        }
    }

    @Test func tracksThatComeWhileItPlaysJoinTheRoundAndANextOneThatWouldPlayAgainGivesWay() {
        let some = ["a", "b", "c"]
        for seed in seeds {
            for before in 1...6 {
                let order = order(some, seed: seed)
                let played = go(order, before)
                let (current, next) = (order.current, order.next())
                order.tracks = all
                #expect(order.current == current)
                let round = Array(played.suffix(before % 3 == 0 ? 3 : before % 3))
                if round.count < 3 {
                    #expect(order.next() == next)
                } else {
                    #expect(["d", "e"].contains(order.next()?.track))
                }
                // No round is over before the new ones have played.
                #expect(sorted(round + go(order, all.count - round.count)) == all)
            }
        }
    }

    @Test func afterGoingBackTracksThatComeWaitUntilItIsForwardAgainWhereItWas() {
        for seed in seeds {
            let order = order(["a", "b", "c"], seed: seed)
            let played = go(order, 3)
            _ = order.next()
            order.back()
            order.back()
            order.tracks = all
            #expect(go(order, 2) == Array(played.dropFirst()))
            #expect(sorted(go(order, 2)) == ["d", "e"])
        }
    }

    @Test func aTrackThatIsPutInHasPlayedInThisRoundAlsoWhenItWasTheNextOneOrCameLater() {
        for seed in seeds {
            for other in all {
                for back in 0...2 {
                    let order = order(all, seed: seed)
                    let played = go(order, 3)
                    _ = order.next()
                    for _ in 0..<back { order.back() }
                    let again = order.next()?.track == other && back > 0 ? back - 1 : back
                    order.put(other)
                    // First come those that it went back from.
                    let chosen = Array(go(order, again + 2 * all.count).dropFirst(again))
                    // Those of this round that are left, and then a whole round without a repeat.
                    let left = all.filter { !played.contains($0) && $0 != other }
                    let which: Comment = "seed \(seed), \(other), \(back) back"
                    #expect(sorted(Array(chosen.prefix(left.count))) == left, which)
                    #expect(
                        sorted(Array(chosen.dropFirst(left.count).prefix(all.count))) == all, which)
                }
            }
        }
    }

    @Test func aTrackThatIsRemovedAndPutBackAtOnceHasNeverBeenAway() {
        for seed in seeds {
            for track in all {
                for back in 0...2 {
                    let order = order(all, seed: seed)
                    let played = go(order, 8)
                    for _ in 0..<back { order.back() }
                    let isCurrent = order.current?.track == track
                    order.remove(track)
                    let now = order.current
                    order.putBack(track)
                    order.tracks = all
                    #expect(order.current == now)  // what plays plays on

                    var before: [String?] = []
                    while order.back() { before.append(order.current?.track) }
                    let place = played.count - back - (isCurrent ? 0 : 1)
                    #expect(
                        before.reversed() == Array(played.prefix(place)),
                        "seed \(seed), \(track), \(back) back")
                }
            }
        }
    }
}
