import Foundation
import Testing

/// How `until` waits, with which nearly every test waits.
@MainActor @Suite struct UntilTests {
    /// Most suites share the main thread, and one of them may hold it for longer than another one has
    /// patience. What that one waits for then needs one more turn, and gets it.
    @Test func theTimeInWhichAnotherOneHeldTheMainThreadDoesNotCount() async throws {
        var isThere = false
        Task { @MainActor in
            usleep(400_000)
            Task { @MainActor in isThere = true }
        }
        #expect(try await comes(within: .milliseconds(300)) { isThere })
    }

    @Test func whatDoesNotComeIsGivenUpOnceItCouldLookForThatLong() async throws {
        let clock = ContinuousClock()
        let begin = clock.now
        #expect(try await !comes(within: .milliseconds(200)) { false })
        #expect(clock.now - begin >= .milliseconds(200))
    }
}
