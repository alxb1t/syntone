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

    enum Sought: CaseIterable { case playing, paused, pausedAndSoughtBefore }

    /// Its beats were read when it was opened. A library that cannot be read at the moment of a seek
    /// takes them from no track that is open: it is not asked for them again.
    @Test(arguments: Sought.allCases)
    func soughtWhileTheLibraryCannotBeReadTheTrackStillPulsesOnItsBeats(
        _ how: Sought
    ) async throws {
        let beats = Array(stride(from: 0.21, to: 60, by: 0.47))
        var pulsing = left
        pulsing.beats = "\(beats)"
        let player = try await open([pulsing, right], pulse: .high)
        player.play()
        try await ready(player)
        _ = try record(second)
        if how != .playing {
            player.pause()
            try await rested()
        }
        if how == .pausedAndSoughtBefore {
            player.seek(to: 20)
            try await until { player.isOpen }
        }
        try folder.run("UPDATE meta SET schema_version = 5")

        player.seek(to: 30)
        player.play()
        try await ready(player)

        // From the end of the fade on, none of the place before is in it.
        let heard = try record(2 * second).left
        var pulse = Pulse(beats: beats)
        let gains = (Player.seek..<2 * second).map {
            pulse.gain(at: 30 + Double($0) / Sound.rate, depth: PulseStrength.high.depth)
        }
        #expect(zip(heard[Player.seek...], gains).allSatisfy { abs(Double($0) - 0.5 * $1) < 1e-5 })
        #expect(files.asked.filter { $0 == "right" }.count == 1)
    }

    /// The library could not be read when the track was to play, and can be again.
    @Test func aTrackThatWasOpenedWithoutItsBeatsPulsesOnThemFromASeekOn() async throws {
        let beats = Array(stride(from: 0.21, to: 60, by: 0.47))
        var pulsing = left
        pulsing.beats = "\(beats)"
        let player = try await open([pulsing, right], pulse: .high)
        try folder.run("UPDATE meta SET schema_version = 5")
        player.play()
        try await ready(player)
        let depth = PulseStrength.high.depth
        let before = try record(second).left
        var even = Pulse(beats: [])
        let evenly = (soft..<second).map { even.gain(at: Double($0) / Sound.rate, depth: depth) }
        #expect(zip(before[soft...], evenly).allSatisfy { abs(Double($0) - 0.5 * $1) < 1e-5 })
        try folder.run("UPDATE meta SET schema_version = 4")

        player.seek(to: 30)
        try await ready(player)

        let heard = try record(2 * second).left
        var pulse = Pulse(beats: beats)
        let gains = (Player.seek..<2 * second).map {
            pulse.gain(at: 30 + Double($0) / Sound.rate, depth: depth)
        }
        #expect(zip(heard[Player.seek...], gains).allSatisfy { abs(Double($0) - 0.5 * $1) < 1e-5 })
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
