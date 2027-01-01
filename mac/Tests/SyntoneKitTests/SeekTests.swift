import Foundation
import Testing

@testable import SyntoneKit

/// The current track goes on from another place in it. The cases of the web app, and what is heard:
/// `web/src/player/seek.test.ts`.
@MainActor final class SeekTests: PlayerSuite {
    private let stairs = PlayerSuite.stairs

    @Test func soughtWhilePausedTheSameTrackIsAtThatPlaceAndStaysPaused() async throws {
        let player = try await open([stairs, right])
        #expect(player.place == 0)

        player.seek(to: 25)

        #expect(player.place == 25)
        #expect(player.track?.name == "stairs")
        #expect(!player.isPlaying && !player.hasPrevious)

        player.play()
        try await ready(player)
        let heard = try record(second)
        #expect(isLevel(heard, 0.3, 0))
        #expect(heard.largestStep < click)
        #expect(player.place == 26)
    }

    @Test func soughtAfterAPauseItGoesOnThereAndNothingOfThePlaceBeforeIsHeard() async throws {
        let player = try await open([stairs, right])
        player.play()
        try await ready(player)
        #expect(isLevel(try record(25 * second), 0.3, 0))
        player.pause()
        _ = try record(soft)

        // It is quieter there than where it was, so whatever is left of that would be heard.
        player.seek(to: 5)

        #expect(!player.isPlaying)
        #expect(player.place == 5)
        player.play()
        try await ready(player)
        let heard = try record(5_000)
        #expect(isLevel(heard, 0.1, 0))
        #expect(heard.left.allSatisfy { $0 < 0.101 })
        #expect(heard.largestStep < click)
    }

    @Test func whileItPlaysTheSoundGoesOverToThatPlaceInAFifthOfASecond() async throws {
        let player = try await open([stairs, right])
        player.play()
        try await ready(player)
        #expect(isLevel(try record(second), 0.1, 0))

        player.seek(to: 45)

        // At once, while the sound is on its way from the disk.
        #expect(player.place == 45)
        #expect(player.isPlaying && !player.hasPrevious)
        try await ready(player)
        let fade = try record(9_600)
        #expect(fade.largestStep < click)
        // Half way both are there, and as loud together as each alone.
        #expect(abs(fade.left[4_799] - (0.1 + 0.5) * Float(0.5.squareRoot())) < 1e-3)
        #expect(isLevel(fade, 0.5, 0))
        #expect(isLevel(try record(second), 0.5, 0))
        #expect(abs(player.place - 46.2) < 1e-9)
    }

    @Test func thePlaceIsExactToTheSample() async throws {
        let player = try await open([stairs, right])
        player.play()
        try await ready(player)
        _ = try record(second)

        player.seek(to: 29.5)

        try await ready(player)
        let heard = try record(second / 2 + 1)
        #expect(abs(heard.left[second / 2 - 1] - 0.3) < 1e-4)
        #expect(abs(heard.left[second / 2] - 0.4) < 1e-4)
    }

    @Test func itEndsWhereItEndsAndTheTrackThatWasNextFollows() async throws {
        let player = try await open([stairs, right, left])
        player.play()
        try await ready(player)
        _ = try record(second)

        player.seek(to: 50)

        try await ready(player)
        // 10 seconds are left, and the last 4 are the fade into the next.
        _ = try record(5 * second)
        #expect(player.track?.name == "stairs")
        let over = try record(5 * second)
        try await until { player.track?.name == "right" }
        #expect(isLevel(over, 0, 0.5))
        #expect(abs(player.place - 4) < 0.1)
        try await ready(player)
    }

    @Test func theNextTrackBeginsAtItsStartAndSoDoesTheOneThatWasSoughtWhenItComesAgain()
        async throws
    {
        let player = try await open([stairs, right])
        player.seek(to: 25)
        #expect(player.place == 25)
        player.next()
        #expect(player.track?.name == "right")
        #expect(player.place == 0)

        player.seek(to: 40)
        #expect(player.place == 40)
        player.previous()
        #expect(player.track?.name == "stairs")
        #expect(player.place == 0)

        player.play()
        try await ready(player)
        #expect(isLevel(try record(second), 0.1, 0))
        player.next()
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0, 0.5))
        #expect(player.place == 2)
    }

    @Test func aPlaceBeforeTheStartOrTooNearTheEndIsHeldToTheTrack() async throws {
        let player = try await open([stairs, right])
        player.seek(to: -3)
        #expect(player.place == 0)

        // Wherever a track begins it has 8 seconds at least, for its two fades.
        player.seek(to: 57)
        #expect(player.place == 52)
        player.seek(to: 100)
        #expect(player.place == 52)

        player.play()
        try await ready(player)
        #expect(isLevel(try record(second), 0.6, 0))
        #expect(player.place == 53)
    }

    @Test func withoutATrackThereIsNothingToSeekIn() async throws {
        let player = try await open([])
        player.seek(to: 10)
        #expect(player.track == nil)
        #expect(player.place == 0)
    }

    @Test func thePlaceThatItWasMovedToIsWhereItGoesOnWhenTheAppIsOpenedAgain() async throws {
        let player = try await open([stairs, right])
        player.seek(to: 25)

        let next = await start()
        #expect(next.track?.name == "stairs")
        #expect(next.place == 25)
    }
}
