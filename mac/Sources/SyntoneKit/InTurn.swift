import Observation

/// Saves one value after another, so that quick changes cannot overtake each other on their way: the
/// last one counts, and those that it overtakes while they wait are not saved at all.
@MainActor @Observable final class InTurn<Value: Sendable> {
    private(set) var isSaving = false
    /// Whether there is one after that which is on its way.
    var isWaiting: Bool { waiting != nil }
    /// Why the last one could not be saved. It holds until the next one that can.
    private(set) var notSaved: LibraryRefusal?
    /// Called with each one that was saved.
    @ObservationIgnored var onSaved: (Value) -> Void = { _ in }
    /// Called with each one that could not be saved.
    @ObservationIgnored var onNotSaved: (Value) -> Void = { _ in }
    private var waiting: Value?
    private let send: (Value) async throws(LibraryRefusal) -> Void

    init(send: @escaping (Value) async throws(LibraryRefusal) -> Void) {
        self.send = send
    }

    func save(_ value: Value) {
        waiting = value
        if isSaving { return }
        isSaving = true
        Task {
            while let next = waiting {
                waiting = nil
                do throws(LibraryRefusal) {
                    try await send(next)
                    notSaved = nil
                    onSaved(next)
                } catch {
                    notSaved = error
                    onNotSaved(next)
                }
            }
            isSaving = false
        }
    }

    /// The one that waits is not saved after all. The one that is on its way still is.
    func forget() { waiting = nil }
}
