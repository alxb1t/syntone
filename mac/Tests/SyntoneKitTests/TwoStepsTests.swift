import Testing

@testable import SyntoneKit

/// The cases of the web app: `web/src/parts/verdicts.test.tsx`.
@MainActor @Suite struct TwoStepsTests {
    let time = TestTime()
    let steps: TwoSteps

    init() { steps = TwoSteps(time: time.time) }

    @Test func theFirstPressAsksAndTheSecondDoesIt() {
        #expect(!steps.isAsking(for: "one"))
        #expect(!steps.press(for: "one"))
        #expect(steps.isAsking(for: "one"))
        #expect(steps.press(for: "one"))
        #expect(!steps.isAsking(for: "one"))
        #expect(!steps.press(for: "one"))
    }

    @Test func after4SecondsTheQuestionIsOffAndEachHasItsWhole4() async throws {
        #expect(!steps.press(for: "one"))
        try await pass(.seconds(3))
        steps.callOff()
        #expect(!steps.isAsking(for: "one"))

        #expect(!steps.press(for: "one"))
        try await pass(.milliseconds(3_999))
        #expect(steps.isAsking(for: "one"))
        time.pass(.milliseconds(1))
        try await until { !steps.isAsking(for: "one") }
        #expect(!steps.press(for: "one"))
    }

    @Test func askedForOneTrackItIsNeverDoneToAnother() {
        #expect(!steps.press(for: "one"))
        #expect(!steps.isAsking(for: "two"))
        #expect(!steps.press(for: "two"))
        #expect(steps.isAsking(for: "two"))
        #expect(!steps.isAsking(for: "one"))
    }

    /// Nor is a key that is held down.
    @Test func aDoubleClickIsTheFirstStepAndNotBoth() {
        #expect(!steps.press(for: "one"))
        #expect(!steps.press(for: "one", isRepeat: true))
        #expect(steps.isAsking(for: "one"))
        #expect(steps.press(for: "one"))
        #expect(!steps.press(for: "one", isRepeat: true))
        #expect(!steps.isAsking(for: "one"))
    }

    /// Whoever sleeps already has gone to sleep, and whoever wakes up has done what it does.
    private func pass(_ duration: Duration) async throws {
        try await until { time.isAwaited(within: .seconds(4)) }
        time.pass(duration)
        for _ in 0..<100 { await Task.yield() }
    }
}
