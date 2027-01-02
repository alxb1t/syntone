import Testing

@testable import SyntoneKit

/// `docs/sitting.test-vector.json`: the numbers that both apps are tested with. All times are in seconds.
struct SittingVector: Decodable {
    struct Case: Decodable, CustomTestStringConvertible {
        struct Start: Decodable {
            let played, last: Double
        }
        struct Step: Decodable {
            let now, sound: Double
            let isOver: Bool
            let played, last: Double
        }
        let name: String
        let start: Start
        let steps: [Step]
        var testDescription: String { name }
    }

    struct Face: Decodable, CustomTestStringConvertible {
        let seconds: Double
        let face: String
        var testDescription: String { "\(seconds) s are \(face)" }
    }

    let cases: [Case]
    let faces: [Face]

    static let page: Self = sharedNumbers("sitting")
}

@Suite struct SittingTests {
    @Test(arguments: SittingVector.page.cases)
    func theSittingIsTheOneOfThePage(given: SittingVector.Case) {
        var sitting = Sitting(
            played: .seconds(given.start.played), last: .seconds(given.start.last))
        for step in given.steps {
            let (now, sound) = (Duration.seconds(step.now), Duration.seconds(step.sound))
            #expect(sitting.isOver(at: now, after: sound) == step.isOver, "at \(step.now)")
            sitting.goOn(at: now, after: sound)
            #expect(abs(sitting.played / .seconds(1) - step.played) < 0.000001, "at \(step.now)")
            #expect(abs(sitting.last / .seconds(1) - step.last) < 0.000001, "at \(step.now)")
        }
    }

    /// The very way from the sitting to the window: `Player` keeps the whole seconds.
    @Test(arguments: SittingVector.page.faces)
    func theClockShowsHoursMinutesAndWholeSeconds(given: SittingVector.Face) {
        let sitting = Sitting(played: .seconds(given.seconds), last: .zero)
        #expect(Sitting.face(of: sitting.seconds) == given.face)
    }
}
