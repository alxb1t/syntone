import Testing

@testable import hour

/// What `make mac-hour` takes for a fault: `FAULT=pause` and `FAULT=gap` show that it finds them.
@Suite struct WallTests {
    private static let way = Way(device: 1, source: 10, rate: 48_000)

    /// Play was pressed, and it plays there.
    private func playing(on way: Way = way) -> Wall {
        var wall = Wall()
        wall.play()
        let isRight = wall.start(on: way, after: nil)
        #expect(isRight)
        return wall
    }

    @Test func theSoundOfAnHourIsWholeAlsoOnLoudspeakersWithAClockOfTheirOwn() {
        var wall = playing()
        // They are a ten-thousandth too slow, and asked for a piece ahead at each end.
        wall.pause(at: 1900, on: Self.way)
        wall.play()
        let isRight = wall.start(on: Self.way, after: .init(from: 100, to: 1900.02, asked: 1799.85))
        #expect(isRight)
        wall.pause(at: 3800, on: Self.way)
        wall.end(.init(from: 2000, to: 3800.02, asked: 1799.85))
        #expect(wall.lasted > 3600)
        #expect(wall.isWhole)
    }

    @Test(arguments: [0.6, -0.6])
    func aHoleThatNobodyCountedIsMissing(hole: Double) {
        var wall = playing()
        wall.pause(at: 3600, on: Self.way)
        wall.end(.init(from: 0, to: 3600, asked: 3600 - hole))
        #expect(abs(wall.missing - hole) < 1e-9)
        #expect(!wall.isWhole)
    }

    /// The loudspeakers have stopped asking before Pause was pressed.
    @Test func theTimeBeforeAPauseCountsAlsoWhenNothingWasAskedForAnyMore() {
        var wall = playing()
        wall.pause(at: 60, on: Self.way)
        wall.end(.init(from: 0, to: 57, asked: 57))
        #expect(wall.missing == 3)
        #expect(!wall.isWhole)
    }

    /// Others are chosen now: the app waits a second whether the headphones are gone.
    @Test(arguments: [Way(device: 2, source: nil, rate: 48_000), nil])
    func theTimeAfterTheHeadphonesHaveGoneIsNotMissing(now: Way?) {
        var wall = playing()
        wall.end(.init(from: 0, to: 57, asked: 57))
        #expect(wall.missing == 0)

        wall = playing()
        wall.pause(at: 57.9, on: now)
        wall.end(.init(from: 0, to: 57, asked: 57))
        #expect(wall.missing == 0)
    }

    @Test func anEngineThatStartsAgainWithoutAReasonIsAFaultAndTheWaitForItIsMissing() {
        var wall = playing()
        let isRight = wall.start(on: Self.way, after: .init(from: 0, to: 57, asked: 57))
        #expect(!isRight)
        wall.pause(at: 100, on: Self.way)
        wall.end(.init(from: 0, to: 100, asked: 98))
        #expect(wall.missing == 2)
    }

    /// The last: others were chosen and these again, and the app started the engine only then.
    @Test(arguments: [
        Way(device: 2, source: 10, rate: 48_000), Way(device: 1, source: 10, rate: 44_100),
        Way(device: 1, source: 10, rate: 48_000, choice: 2),
    ])
    func anEngineThatStartsAgainForOtherLoudspeakersIsNoFault(now: Way) {
        var wall = playing()
        let isRight = wall.start(on: now, after: .init(from: 0, to: 57, asked: 57))
        #expect(isRight)
        #expect(wall.missing == 0)
    }

    @Test func aPauseThatNobodyAskedForIsRightOnlyWhenTheLoudspeakersHaveGone() {
        func isRight(_ now: Way?, isThere: Bool = true) -> Bool {
            Way.isPauseRight(before: Self.way, now: now, isThere: isThere)
        }
        let others = Way(device: 2, source: 10, rate: 48_000)
        #expect(!isRight(Self.way))
        #expect(!isRight(Way(device: 1, source: 10, rate: 44_100)))
        #expect(!isRight(others))
        #expect(isRight(others, isThere: false))
        #expect(isRight(Self.way, isThere: false))
        #expect(isRight(Way(device: 1, source: 20, rate: 48_000)))
        // Nor are there any others.
        #expect(isRight(nil))
    }

    @Test func theWayOfTheSoundIsAskedOfMacOS() throws {
        let now = try #require(Way.now)
        #expect(now.isThere && now.rate > 0)
        #expect(!Way(device: .max, source: nil, rate: 0).isThere)
    }
}
