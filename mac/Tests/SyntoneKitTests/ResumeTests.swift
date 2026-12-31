import Foundation
import Testing

@testable import SyntoneKit

/// The app is opened again, and the track goes on where it was.
@MainActor final class ResumeTests: PlayerSuite {
    /// Half a minute at one level, and from there on at another: the sound tells where the track is.
    private let long = TestTrack(
        name: "long",
        sound: Noise(frames: 1_440_000, level: 0.5, right: 0)
            + Noise(frames: 1_440_000, level: 0.25, right: 0))

    /// Plays the second track up to this place, in seconds, and then the app is quit.
    private func quit(at seconds: Int) async throws {
        let player = try await open([right, long])
        player.next()
        player.play()
        try await ready(player)
        _ = try record(seconds * second)
        #expect(player.track?.name == "long")
        player.keepPlace()
    }

    @Test func itOpensPausedAtThePlaceWhereTheTrackWas() async throws {
        try await quit(at: 35)
        let player = await start()

        #expect(player.track?.name == "long")
        #expect(abs(player.place - 35) < 0.1)
        #expect(!player.isPlaying)
        #expect(!player.hasPrevious)

        player.play()
        try await ready(player)
        let heard = try record(second)
        #expect(isLevel(heard, 0.25, 0))
        #expect(heard.largestStep < click)
        #expect(abs(player.place - 36) < 0.1)
    }

    @Test func theTrackEndsWhereItEndsAndTheNextBeginsAtItsStart() async throws {
        try await quit(at: 40)
        let player = await start()
        player.play()
        try await ready(player)

        // 20 seconds are left, and the last 4 are the fade into the next.
        _ = try record(15 * second)
        #expect(player.track?.name == "long")
        let over = try record(6 * second)
        try await until { player.track?.name == "right" }
        #expect(isLevel(over, 0, 0.5))
        #expect(abs(player.place - 5) < 0.1)

        player.previous()
        #expect(player.track?.name == "long")
        #expect(player.place == 0)
    }

    @Test func openedAndQuitWithoutAPressItKeepsThePlace() async throws {
        try await quit(at: 35)
        await start().keepPlace()
        #expect(abs(await start().place - 35) < 0.1)
    }

    @Test func thePlaceIsKeptWhileItPlaysAndWithPause() async throws {
        let player = try await open([long])
        player.play()
        try await ready(player)
        _ = try record(12 * second)
        try await until { player.played == 12 }
        var place = await start().place
        #expect(abs(place - 12) < 0.1)

        _ = try record(second)
        player.pause()
        place = await start().place
        #expect(abs(place - player.place) < 0.1)
    }

    @Test func aTrackThatIsAsGoodAsOverDoesNotComeAgain() async throws {
        try await quit(at: 52)
        let player = await start()
        #expect(player.track?.name == "right")
        #expect(player.place == 0)
    }

    @Test(arguments: [
        "UPDATE verdicts SET not_for_me_at = '2026-03-02T00:00:00Z' WHERE track LIKE '%long%'",
        "UPDATE player SET category = 'Classical'",
    ])
    func aTrackThatIsGoneOrNotInTheSelectionIsNotGoneBackTo(change: String) async throws {
        let player = try await open([
            long, Self.tone("classical", 0, 0.5, category: "Classical"),
        ])
        player.play()
        try await ready(player)
        _ = try record(35 * second)
        player.keepPlace()
        try folder.run(change)

        let next = await start()
        #expect(next.track?.name == "classical")
        #expect(next.place == 0)
    }

    @Test(
        arguments: [["track": 5], ["track": "right"], ["track": "right", "seconds": -4.0]]
            as [[String: any Sendable]])
    func whatIsNoPlaceIsLeftAlone(kept: [String: any Sendable]) async throws {
        folder.defaults.set(kept, forKey: "place")
        let player = try await open([left])
        #expect(player.track?.name == "left")
        #expect(player.place == 0)
    }
}
