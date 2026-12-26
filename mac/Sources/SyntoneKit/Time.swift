/// The time by which something ends that is no sound, such as a sitting. A test has one of its own, so
/// that it need not wait.
package struct Time {
    /// Since some moment. It goes on while the Mac sleeps.
    package let now: @MainActor () -> Duration
    /// Returns when that time has come, or when the task is cancelled. It may be so much later, which
    /// lets the Mac rest.
    package let sleep: @MainActor (_ until: Duration, _ tolerance: Duration) async -> Void

    package static var system: Time {
        let clock = ContinuousClock()
        let start = clock.now
        return Time(
            now: { clock.now - start },
            sleep: { try? await clock.sleep(until: start + $0, tolerance: $1) })
    }
}
