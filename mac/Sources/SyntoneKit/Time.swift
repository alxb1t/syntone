/// The time by which a sitting ends. A test has one of its own, so that it need not wait.
struct Time {
    /// Since some moment. It goes on while the Mac sleeps.
    let now: @MainActor () -> Duration
    /// Returns when that time has come, or when the task is cancelled.
    let sleep: @MainActor (_ until: Duration) async -> Void

    static var system: Time {
        let clock = ContinuousClock()
        let start = clock.now
        return Time(
            now: { clock.now - start },
            sleep: { try? await clock.sleep(until: start + $0, tolerance: .seconds(1)) })
    }
}
