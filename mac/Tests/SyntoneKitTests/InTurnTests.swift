import Testing

@testable import SyntoneKit

@MainActor @Suite struct InTurnTests {
    @Test func oneSaveWaitsForTheOtherAndOnlyTheLastOfThoseThatWaitIsSent() async throws {
        var sent: [String] = []
        var end: CheckedContinuation<Void, Never>?
        let saves = InTurn<String> { value in
            sent.append(value)
            await withCheckedContinuation { end = $0 }
            end = nil
        }

        for value in ["a", "b", "c"] {
            saves.save(value)
            try await until { end != nil }
        }
        #expect(sent == ["a"])

        end?.resume()
        try await until { sent.count == 2 && end != nil }
        #expect(sent == ["a", "c"])

        end?.resume()
        try await until { !saves.isSaving }
        #expect(sent == ["a", "c"])

        saves.save("d")
        try await until { sent.count == 3 && end != nil }
        #expect(sent == ["a", "c", "d"])
        end?.resume()
        try await until { !saves.isSaving }
    }
}
