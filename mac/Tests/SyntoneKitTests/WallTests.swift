import Testing

@testable import hour

/// What `make mac-hour` takes for a fault: `FAULT=pause` and `FAULT=gap` show that it finds them.
@Suite struct WallTests {
    @Test func theSoundOfAnHourIsWholeAlsoOnLoudspeakersWithAClockOfTheirOwn() {
        var wall = Wall()
        // They are a ten-thousandth too slow, and asked for a piece ahead at each end.
        wall.add(.init(from: 100, to: 1900.02, asked: 1799.85), until: 1900)
        wall.add(.init(from: 2000, to: 3800.02, asked: 1799.85), until: 3800)
        #expect(wall.isWhole)
    }

    @Test(arguments: [0.6, -0.6])
    func aHoleThatNobodyCountedIsMissing(hole: Double) {
        var wall = Wall()
        wall.add(.init(from: 0, to: 3600, asked: 3600 - hole), until: 3600)
        #expect(abs(wall.missing - hole) < 1e-9)
        #expect(!wall.isWhole)
    }

    /// The loudspeakers have stopped asking before Pause was pressed.
    @Test func theTimeBeforeAPauseCountsAlsoWhenNothingWasAskedForAnyMore() {
        var wall = Wall()
        wall.add(.init(from: 0, to: 57, asked: 57), until: 60)
        #expect(wall.missing == 3)
        #expect(!wall.isWhole)
    }

    /// Without a press the stretch ended with the headphones.
    @Test func theTimeAfterTheHeadphonesHaveGoneIsNotMissing() {
        var wall = Wall()
        wall.add(.init(from: 0, to: 57, asked: 57), until: nil)
        #expect(wall.missing == 0)
    }

    @Test func aPauseThatNobodyAskedForIsRightOnlyWhenTheLoudspeakersHaveGoneOrAreOthers() {
        let way = Way(device: 1, source: 10, rate: 48_000)
        func isRight(_ now: Way?, isThere: Bool = true) -> Bool {
            Way.isPauseRight(before: way, now: now, isThere: isThere)
        }
        #expect(!isRight(way))
        #expect(!isRight(Way(device: 1, source: 10, rate: 44_100)))
        #expect(isRight(way, isThere: false))
        #expect(isRight(Way(device: 2, source: 10, rate: 48_000)))
        #expect(isRight(Way(device: 1, source: 20, rate: 48_000)))
        #expect(isRight(nil))
    }

    @Test func theWayOfTheSoundIsAskedOfMacOS() throws {
        let now = try #require(Way.now)
        #expect(now.isThere && now.rate > 0)
        #expect(!Way(device: .max, source: nil, rate: 0).isThere)
    }
}
