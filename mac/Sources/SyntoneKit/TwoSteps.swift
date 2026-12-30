import Observation

/// A press that takes two steps: the first asks, the second does it. The question is off after 4
/// seconds, and whoever shows it calls it off at Esc, at a click anywhere else and when another track
/// takes the place. The web app has the same rule in `web/src/parts/useTwoSteps.ts`.
@MainActor @Observable public final class TwoSteps {
    /// How long the question stands.
    static let patience = Duration.seconds(4)

    /// The `id` of the track that it asks about.
    private var subject: String?
    private let time: Time
    @ObservationIgnored private var waiting: Task<Void, Never>?

    public convenience init() { self.init(time: .system) }

    init(time: Time) { self.time = time }

    isolated deinit { waiting?.cancel() }

    public var isAsked: Bool { subject != nil }

    public func isAsking(for id: String) -> Bool { subject == id }

    /// True when it was the second one, and it is to be done. A repeat, which is the second press of a
    /// double click or of a key that is held down, is no step.
    public func press(for id: String, isRepeat: Bool = false) -> Bool {
        if isRepeat { return false }
        let isSecond = isAsking(for: id)
        callOff()
        if !isSecond { ask(id) }
        return isSecond
    }

    public func callOff() {
        subject = nil
        waiting?.cancel()
        waiting = nil
    }

    private func ask(_ id: String) {
        subject = id
        let end = time.now() + Self.patience
        waiting = Task { [weak self, time] in
            await time.sleep(end, .zero)
            if !Task.isCancelled { self?.callOff() }
        }
    }
}
