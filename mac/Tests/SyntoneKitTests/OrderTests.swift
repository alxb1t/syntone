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

/// The cases of the web app: `web/src/player/order.test.ts`.
@Suite struct OrderTests {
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

    @Test func oneTrackAloneComesAgainAndAgainEachTimeInItsOwnTurn() {
        let order = order(["a"])
        order.forward()
        let first = order.current
        order.forward()
        #expect(order.current?.track == "a")
        #expect(order.current != first)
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

    @Test func withoutATrackThereIsNoTurn() {
        let order = order([])
        order.forward()
        #expect(order.current == nil)
    }

    @Test func theNextOneIsKnownBeforeItsTurnAndStays() {
        let order = order(all)
        order.forward()
        let next = order.next()
        #expect(next != nil)
        #expect(order.next() == next)
        order.forward()
        #expect(order.current == next)
    }

    @Test func itGoesBackToTheFirstAndForwardAgainTheSameWay() {
        let order = order(all)
        let played = go(order, 7)

        var back: [String?] = []
        while order.back() { back.append(order.current?.track) }

        #expect(back == played.dropLast().reversed())
        #expect(!order.hasPrevious)
        #expect(order.current?.track == played[0])
        #expect(go(order, 6) == Array(played.dropFirst()))
    }

    @Test func theNextOneIsNotOneOfThoseThatCannotBePlayed() throws {
        let order = order(all)
        order.forward()
        let current = try #require(order.current?.track)
        var cannot: Set<String> = []
        while cannot.count < 4 {
            let next = try #require(order.next(cannot: cannot)).track
            #expect(next != current)  // while there is another
            #expect(!cannot.contains(next))
            cannot.insert(next)
        }
        #expect(order.next(cannot: cannot)?.track == current)
        cannot.insert(current)
        #expect(order.next(cannot: cannot) == nil)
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

    @Test func aCurrentOneThatCannotBePlayedIsPassedOverTheWayItWasGoing() throws {
        let order = order(all)
        let played = go(order, 3).compactMap(\.self)

        order.back()
        order.passOver(cannot: [played[1]])
        #expect(order.current?.track == played[0])
        // The first one neither: back there is none left, so it is forward.
        order.passOver(cannot: [played[0], played[1]])
        #expect(order.current?.track == played[2])
        #expect(!order.hasPrevious)

        let fourth = try #require(go(order, 1)[0])
        order.passOver(cannot: [fourth])
        #expect(![played[2], fourth].contains(order.current?.track))
        order.back()
        #expect(order.current?.track == played[2])
    }

    @Test func whenNoneCanBePlayedNoneIsCurrent() throws {
        let order = order(["a", "b"])
        order.forward()
        var cannot: Set = [try #require(order.current).track]
        order.passOver(cannot: cannot)
        cannot.insert(try #require(order.current).track)
        order.passOver(cannot: cannot)
        #expect(order.current == nil)
        order.forward()  // another try
        #expect(order.current != nil)
    }

    @Test func aNextOneThatIsNoLongerAmongTheTracksGivesItsTurnToAnother() {
        let order = order(["a", "b", "c"])
        order.forward()
        let current = order.current
        let next = order.next()?.track
        order.tracks.removeAll { $0 == next }
        #expect(order.next() != nil)
        #expect(order.next()?.track != next)
        #expect(order.current == current)

        // The current one plays on, and then there is none; back it is still there.
        order.tracks = []
        #expect(order.next() == nil)
        #expect(order.current == current)
        order.forward()
        #expect(order.current == nil)
        order.back()
        #expect(order.current == current)
    }

    @Test func itForgetsWhatPlayedBeforeTheCurrentOneAndOnlyThat() {
        let order = order(all)
        let played = go(order, 3)
        let (current, next) = (order.current, order.next())
        order.forget()
        #expect(!order.hasPrevious)
        #expect(!order.back())
        #expect(order.current == current)
        #expect(order.next() == next)
        // The shuffle goes on: the others of this round come first.
        #expect(sorted(played + go(order, 2)) == all)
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

    @Test func afterTheCurrentOneIsRemovedTheNextOnePlaysAndGoingBackPassesItBy() throws {
        let order = order(all)
        let played = go(order, 3).compactMap(\.self)
        let next = order.next()

        order.remove(played[2])
        #expect(order.current == next)
        #expect(!order.tracks.contains(played[2]))
        order.back()
        #expect(order.current?.track == played[1])
        order.back()
        #expect(order.current?.track == played[0])
        #expect(!go(order, 20).contains(played[2]))
    }

    @Test func aRemovedTrackIsGoneFromTheTurnsBeforeAndAfterTheCurrentOne() throws {
        let order = order(["a", "b", "c"])
        let played = go(order, 7)
        order.back()
        order.back()
        let current = order.current
        let other = try #require(played.compactMap(\.self).first { $0 != current?.track })

        order.remove(other)
        #expect(order.current == current)
        var back: [String?] = []
        while order.back() { back.append(order.current?.track) }
        #expect(back.reversed() == played.prefix(4).filter { $0 != other })
        #expect(!go(order, 10).contains(other))
    }

    @Test func afterTheLastTrackIsRemovedNoneIsCurrentUntilThereAreTracksAgain() throws {
        let order = order(["a", "b"])
        let played = go(order, 2).compactMap(\.self)
        order.remove(played[0])
        #expect(order.current?.track == played[1])
        order.remove(played[1])
        #expect(order.current == nil)
        order.forward()
        #expect(order.current == nil)

        order.tracks = ["c"]
        #expect(go(order, 1) == ["c"])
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

    // MARK: A track that is chosen by hand

    @Test func aTrackThatIsPutInPlaysNowWhatWasNextStillComesNextAndGoingBackLeadsToTheOneBefore() {
        let order = order(all)
        let played = go(order, 2)
        let next = order.next()
        let other = all.first { !played.contains($0) && $0 != next?.track } ?? ""

        order.put(other)
        #expect(order.current?.track == other)
        #expect(order.next() == next)
        order.back()
        #expect(order.current?.track == played[1])
        #expect(go(order, 2) == [other, next?.track])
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

    @Test func theNextOneThatIsPutInIsNotPlayedTwice() {
        let order = order(all)
        order.forward()
        let next = order.next()
        order.put(next?.track ?? "")
        #expect(order.current == next)
        #expect(order.next()?.track != next?.track)
    }

    @Test func theCurrentOneThatIsPutInBeginsANewTurnInItsOwnPlace() {
        let order = order(all)
        let played = go(order, 2)
        let current = order.current
        let next = order.next()
        order.put(played[1] ?? "")
        #expect(order.current?.track == current?.track)
        #expect(order.current != current)
        #expect(order.next() == next)
        order.back()
        #expect(order.current?.track == played[0])
    }

    @Test func aTrackThatIsNotAmongTheTracksIsPutInTooOnce() {
        let order = order(["a", "b"])
        order.forward()
        order.put("other")
        #expect(order.current?.track == "other")
        #expect(!go(order, 10).contains("other"))

        let empty = self.order([])
        empty.forward()
        empty.put("other")
        #expect(empty.current?.track == "other")
        #expect(!empty.hasPrevious)
        #expect(empty.next() == nil)
        empty.forward()
        #expect(empty.current == nil)
    }
}
