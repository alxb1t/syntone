import Foundation
import Testing

@testable import SyntoneKit

/// The beats of a track are read when it is to play, each by itself: one bad value hides no other track,
/// and a write of the other app costs no read of them.
@MainActor @Suite final class BeatsTests: PlayerSuite {
    /// `right`, with beats that no server writes.
    private var bad: TestTrack {
        var bad = right
        bad.beats = "no list"
        return bad
    }

    @Test func aTrackWhoseBeatsAreNoListIsLeftOutAndToldAndTheOthersPlay() async throws {
        let player = try await open([left, bad, both])
        #expect(names(player) == ["left", "right", "both"])
        #expect(player.track?.name == "left")
        #expect(player.refusal == nil)  // nobody has needed them yet

        player.play()
        try await ready(player)
        #expect(player.refusal == .badBeats(of: "right"))
        #expect(isLevel(try record(second), 0.5, 0))
        player.next()
        #expect(player.track?.name == "both")
        try await ready(player)
        #expect(isLevel(try record(second), 0.3, 0.3))
        player.next()
        #expect(player.track?.name == "left")
        try await ready(player)

        #expect(!player.isBroken)
        #expect(!files.asked.contains("right"))
    }

    @Test func onceItsBeatsAreAListTheTrackIsToldNoMoreAndPlays() async throws {
        let player = try await open([left, bad, both])
        player.play()
        try await ready(player)
        try folder.run("UPDATE verdicts SET own_name = 'Rain' WHERE track = '\(right.id)'")
        try await look(player)
        #expect(player.refusal == .badBeats(of: "Rain"))

        try folder.run("UPDATE tracks SET beats = '[0.5]' WHERE id = '\(right.id)'")
        try await look(player)

        #expect(player.refusal == nil)
        for _ in 1...3 where player.track?.name != "Rain" { player.next() }
        #expect(player.track?.name == "Rain")
        try await ready(player)
        _ = try record(second)
        #expect(isLevel(try record(second), 0, 0.5))
    }

    @Test func ofTwoSuchTracksTheFirstIsToldUntilItIsGone() async throws {
        var other = both
        other.beats = "[0.5, \"one\"]"
        let player = try await open([left, bad, other])
        player.play()
        try await ready(player)
        #expect(player.refusal == .badBeats(of: "right"))
        #expect(files.asked == ["left", "left"])  // it follows itself

        try folder.delete(bad)
        try await look(player)

        #expect(player.refusal == .badBeats(of: "both"))
        #expect(names(player) == ["left", "both"])
    }

    /// The server writes at each step of a session, and at each try for a GPU.
    @Test func afterAWriteOfTheOtherAppNoBeatsAreReadUntilATrackNeedsThem() async throws {
        let beats = [0.21, 0.5, 0.78, 1.3]
        var pulsing = left
        pulsing.beats = "\(beats)"
        let player = try await open([pulsing, right, both], pulse: .high)
        player.play()
        try await ready(player)

        // Were they read again, this would be found.
        try folder.run("UPDATE tracks SET beats = 'no list' WHERE id <> '\(left.id)'")
        try await look(player)

        #expect(player.refusal == nil)
        #expect(names(player) == ["left", "right", "both"])
        #expect(files.asked == ["left", "right"])
        // The track that plays has its beats: they were read when it was opened.
        let heard = try record(2 * second).left
        var pulse = Pulse(beats: beats)
        let gains = (soft..<2 * second).map {
            pulse.gain(at: Double($0) / Sound.rate, depth: PulseStrength.high.depth)
        }
        #expect(zip(heard[soft...], gains).allSatisfy { abs(Double($0) - 0.5 * $1) < 1e-5 })
        // And so has the next one. The one after it is needed now.
        player.next()
        #expect(player.track?.name == "right")
        try await ready(player)
        #expect(player.refusal == .badBeats(of: "both"))
        #expect(files.asked == ["left", "right", "left"])
    }

    /// A save waits for the other app as long as it has to, and the music does not wait with it.
    @Test func aTrackBeginsWhileASaveWaitsForTheOtherApp() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")
        player.setLiked(true, of: left.id)
        await settle()

        player.play()
        try await ready(player)

        #expect(player.isSaving)
        #expect(isLevel(try record(second), 0.5, 0))
        try server.commit()
        try await saved(player)
    }
}
