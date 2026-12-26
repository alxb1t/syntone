/// Saves one value after another, so that quick changes cannot overtake each other on their way: the
/// last one counts, and those that it overtakes while they wait are not saved at all.
@MainActor final class InTurn<Value: Sendable> {
    private(set) var isSaving = false
    private var waiting: Value?
    private let send: (Value) async -> Void

    init(send: @escaping (Value) async -> Void) {
        self.send = send
    }

    func save(_ value: Value) {
        waiting = value
        if isSaving { return }
        isSaving = true
        Task {
            while let next = waiting {
                waiting = nil
                await send(next)
            }
            isSaving = false
        }
    }
}
