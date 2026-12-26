import Testing

@testable import cost

/// When `make mac-cost` fails: what the app may take of one core of the processor.
@Suite struct CostTests {
    /// So many pieces, of which each took so much.
    private func pieces(
        closed: [Double] = [2.9, 3, 3.1, 3], seen: [Double] = [3.1, 3.2, 3.3, 3.2],
        covered: [Double] = [], paused: [Double] = [0.1, 0.2, 0.2, 0.1]
    ) -> [Scene: [Double]] {
        [.closed: closed, .seen: seen, .covered: covered, .paused: paused]
    }

    @Test func whatItTookWhenItWasMeasuredFirstIsNoFault() {
        #expect(Limit.faults(in: pieces()) == [])
    }

    @Test func playingItMayTake5PercentInEachStateOfItsWindow() {
        let much = [5.0, 5.2, 5, 5.2]
        #expect(Limit.faults(in: pieces(closed: [5, 5, 5, 5], seen: [5, 5, 5, 5])) == [])
        #expect(
            Limit.faults(in: pieces(closed: much, seen: much, covered: much)) == [
                "playing, window closed: 5.10 %, and at most 5 %",
                "playing, window seen: 5.10 %, and at most 5 %",
                "playing, window covered: 5.10 %, and at most 5 %",
            ])
    }

    @Test func pausedItMayTakeHalfAPercent() {
        #expect(Limit.faults(in: pieces(paused: [0.5, 0.5])) == [])
        #expect(
            Limit.faults(in: pieces(paused: [0.6, 0.6])) == [
                "paused, window seen: 0.60 %, and at most 0.5 %"
            ])
    }

    @Test func theWindowMayAddHalfAPercent() {
        #expect(Limit.faults(in: pieces(closed: [3, 3], seen: [3.5, 3.5])) == [])
        #expect(
            Limit.faults(in: pieces(closed: [3, 3], seen: [3.6, 3.6])) == [
                "the window seen: 0.60 % more than closed, and at most 0.5 %"
            ])
    }

    /// It counts what a piece took that was unlike the others, for the Mac had to do that too.
    @Test func aPieceUnlikeTheOthersCounts() {
        let closed = [3, 3, 3, 3, 3, 3, 21.0]
        #expect(Limit.faults(in: pieces(closed: closed)).count == 1)
    }

    /// Over the whole time it would still be within the limit.
    @Test func whatGrowsWithTheTimeIsAFaultByTheLastQuarter() {
        let grows = [3, 3, 3, 3, 3, 3, 6, 6.0]
        #expect(
            Limit.faults(in: pieces(closed: grows, seen: grows)) == [
                "playing, window closed: 6.00 % in the last quarter, and at most 5 %",
                "playing, window seen: 6.00 % in the last quarter, and at most 5 %",
            ])
    }

    /// Only a covered window can be impossible to have.
    @Test func whatWasNotMeasuredIsNotRight() {
        #expect(
            Limit.faults(in: pieces(seen: [], paused: [])) == [
                "playing, window seen: it was not measured",
                "paused, window seen: it was not measured",
            ])
    }
}
