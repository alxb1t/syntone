@testable import SyntoneKit

/// A time that passes when a test says so.
@MainActor final class TestTime {
    private var now = Duration.seconds(1_000_000)
    private var sleepers: [(until: Duration, wake: CheckedContinuation<Void, Never>)] = []

    var time: Time {
        Time(
            now: { self.now },
            sleep: { until, _ in
                if until <= self.now { return }
                await withCheckedContinuation { self.sleepers.append((until, $0)) }
            })
    }

    /// Whether somebody wakes up by then.
    func isAwaited(within duration: Duration) -> Bool {
        sleepers.contains { $0.until <= now + duration }
    }

    func pass(_ duration: Duration) {
        now += duration
        let awake = sleepers.filter { $0.until <= now }
        sleepers.removeAll { $0.until <= now }
        for sleeper in awake { sleeper.wake.resume() }
    }
}
