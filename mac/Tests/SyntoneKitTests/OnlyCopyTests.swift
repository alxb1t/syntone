import Foundation
import Testing

@testable import SyntoneKit

/// The app started twice. What it keeps for that is in a folder of the test, and what one copy tells the
/// other goes by the name of the library, which is the test's own: it reaches no real copy.
@MainActor @Suite struct OnlyCopyTests {
    private let folder = try! MusicFolder()

    private func start(on library: String = "music") -> OnlyCopy {
        OnlyCopy(
            playing: folder.url.appending(path: library),
            keptIn: folder.url.appending(path: "kept/here"))
    }

    @Test func theSecondOneOnTheSameLibraryIsNotTheOnlyOne() throws {
        let first = start()
        #expect(first.isTheOne())
        let second = start()
        #expect(!second.isTheOne())
        #expect(second.other == ProcessInfo.processInfo.processIdentifier)
        #expect(start(on: "other music").isTheOne())
        #expect(first.isTheOne())  // however often it is asked
    }

    /// Its folder may come only later, and have several names.
    @Test func aLibraryIsTheSameByAnyOfItsNames() throws {
        let first = start(on: "Music/mine")
        #expect(first.isTheOne())
        let files = FileManager.default
        try files.createDirectory(
            at: folder.url.appending(path: "Music/mine"), withIntermediateDirectories: true)
        try files.createSymbolicLink(
            at: folder.url.appending(path: "link"),
            withDestinationURL: folder.url.appending(path: "Music/mine"))
        for name in ["Music/mine", "Music/mine/", "music/MINE", "link", "link/../Music/./mine"] {
            #expect(!start(on: name).isTheOne(), "\(name)")
        }
    }

    @Test func onceTheFirstHasEndedTheNextIsTheOne() throws {
        var first: OnlyCopy? = start()
        #expect(first?.isTheOne() == true)
        let next = start()
        #expect(!next.isTheOne())
        first = nil
        #expect(next.isTheOne())
        #expect(!start().isTheOne())
    }

    @Test func theSecondOneAsksTheFirstToComeForwardAndNobodyElse() async throws {
        let (first, stranger) = (start(), start(on: "other music"))
        var asked = 0
        #expect(first.isTheOne() && stranger.isTheOne())
        first.onAsked = { asked += 1 }
        stranger.onAsked = { Issue.record("it is not meant") }
        start().ask()
        try await until { asked == 1 }
    }

    /// It is better played twice than not at all.
    @Test func whereNothingCanBeKeptItIsTheOnlyOne() throws {
        try Data().write(to: folder.url.appending(path: "kept"))
        #expect(start().isTheOne())
    }
}
