import AppKit

/// Pauses the player before the Mac sleeps, also when its lid is closed, and when another user takes
/// its screen over. After that it stays paused. The app holds one for as long as it runs.
@MainActor public final class Sleep {
    private static let reasons = [
        NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification,
    ]

    private let center: NotificationCenter
    private var watching: [any NSObjectProtocol] = []

    public convenience init(pausing player: Player) {
        self.init(pausing: player, center: NSWorkspace.shared.notificationCenter)
    }

    init(pausing player: Player, center: NotificationCenter) {
        self.center = center
        watching = Self.reasons.map { reason in
            // On the thread that tells it, and at once: the Mac sleeps when all have returned.
            center.addObserver(forName: reason, object: nil, queue: nil) { [weak player] _ in
                let pause: @MainActor () -> Void = { player?.pauseAtOnce() }
                if Thread.isMainThread {
                    MainActor.assumeIsolated(pause)
                } else {
                    DispatchQueue.main.sync(execute: pause)
                }
            }
        }
    }

    isolated deinit { watching.forEach(center.removeObserver) }
}
