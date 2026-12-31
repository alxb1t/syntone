import Foundation
import Testing

@testable import SyntoneKit

/// A track that is chosen by hand, as in the web app's Library: `playTrack` of `web/src/player/player.ts`.
@MainActor @Suite final class PlayTrackTests: PlayerSuite {
    private let last = PlayerSuite.tone("last", 0.5, 0.3)

    @Test func itPlaysAtOnceWithTheFadeOfAPressAndWhatWasNextFollows() async throws {
        let player = try await open([left, right, both, last])
        player.play()
        try await ready(player)
        var heard = try record(second)

        player.play(both.id)
        #expect(player.track?.name == "both")
        #expect(player.isPlaying)
        #expect(player.hasPrevious)
        #expect(player.fade == 1)
        try await ready(player)
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.largestStep < click)

        // The one that waited for the end of the first.
        player.next()
        #expect(player.track?.name == "right")
        try await ready(player)
        heard = heard + (try record(second + 100))
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
    }

    @Test func previousLeadsBackToTheOneThatPlayedBeforeIt() async throws {
        let player = try await open([left, right, both, last])
        player.next()
        player.play(last.id)
        let back = ["right", "left"]
        for name in back {
            player.previous()
            #expect(player.track?.name == name)
        }
        #expect(!player.hasPrevious)
        // And forward again the same way, to the one that was the next before.
        for name in ["right", "last", "both"] {
            player.next()
            #expect(player.track?.name == name)
        }
    }

    @Test func theOthersFollowEachOnceBeforeAnyPlaysAgain() async throws {
        let tracks = [left, right, both, last]
        let player = try await open(tracks)
        player.play(both.id)
        var played = ["left", "both"]
        for _ in 0..<2 {
            player.next()
            played.append(player.track?.name ?? "none")
        }
        #expect(played.sorted() == tracks.map(\.name).sorted())
        var round: [String] = []
        for _ in tracks {
            player.next()
            round.append(player.track?.name ?? "none")
        }
        #expect(round.sorted() == tracks.map(\.name).sorted())
    }

    @Test func chosenWhileItIsPausedItPlaysFromItsStartAndNothingOfTheOneBeforeIsHeard()
        async throws
    {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.pause()
        _ = try record(soft)

        player.play(both.id)
        #expect(player.track?.name == "both")
        #expect(player.isPlaying)
        try await ready(player)
        let heard = try record(5_000)
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.left.allSatisfy { $0 < 0.301 })
        #expect(player.place < 1)
    }

    @Test func beforeTheFirstPressOfPlayItPlaysToo() async throws {
        let player = try await open([left, right, both])
        player.play(right.id)
        #expect(player.isPlaying)
        try await ready(player)
        let heard = try record(5_000)
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.left.allSatisfy { $0 == 0 })
        #expect(files.asked.first == "right")
    }

    @Test func theCurrentOneBeginsAnew() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(3 * second)
        #expect(player.place >= 3)

        player.play(left.id)
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        try await ready(player)
        let heard = try record(second + 100)
        #expect(isLevel(heard, 0.5, 0))
        #expect(player.place < 2)
        player.next()
        #expect(player.track?.name == "right")
    }

    @Test func oneThatIsNotInTheSelectionPlaysTooButOnlyThisOnce() async throws {
        let steady = Self.tone("steady", 0.3, 0.3, mood: "Steady")
        let player = try await open([left, right, steady], selection: "mood = 'Calm'")
        player.play(steady.id)
        #expect(player.track?.name == "steady")
        #expect(player.selection == .tracks(mood: "Calm"))
        var played: [String?] = []
        for _ in 0..<6 {
            player.next()
            played.append(player.track?.name)
        }
        #expect(played == ["right", "left", "right", "left", "right", "left"])
    }

    @Test func oneThatTheLibraryDoesNotHaveChangesNothing() async throws {
        let player = try await open([left, right, both])
        player.notForMe(both.id)
        for id in ["nothing", both.id] {
            player.play(id)
            #expect(player.track?.name == "left")
            #expect(!player.isPlaying)
            #expect(!player.hasPrevious)
        }
        try await saved(player)
        player.play(both.id)
        #expect(player.track?.name == "left")
    }

    @Test func oneThatCannotBePlayedGivesWayToTheOneThatWasNext() async throws {
        let player = try await open([left, right, both])
        try FileManager.default.removeItem(at: folder.audio(of: both))
        player.play()
        try await ready(player)
        _ = try record(second)

        player.play(both.id)
        try await until { player.track?.name == "right" }
        try await ready(player)
        #expect(player.isPlaying)
        #expect(!player.isBroken)
        #expect(isLevel(try record(2 * second), 0, 0.5))
        player.previous()
        #expect(player.track?.name == "left")
    }
}
