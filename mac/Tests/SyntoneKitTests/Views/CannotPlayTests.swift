import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// Tracks that cannot be played are named in the notice: `docs/design/spec.md`, section 4.1, sentences 1 and 2.
@MainActor @Suite final class CannotPlayTests: WindowSuite {
    private func told(_ player: Player) -> String? { Told(by: player)?.text }

    private let none = "None of these tracks can be played."

    /// So many others were to play after it, and the one that does is held back.
    @Test(arguments: [false, true])
    func itIsNamedBeforeTheNextOnePlaysUntilThatIsSeen(isBroken: Bool) async throws {
        let player = try await open([left, right, both])
        if isBroken {
            try Data("no audio".utf8).write(to: folder.audio(of: left))
        } else {
            try takeAway(left)
        }
        files.held = ["right"]
        let window = await openWindow(for: player)
        await window.press(.space)
        try await until { window.has("left cannot be played.") }
        #expect(!player.isReady && window.has("right"))  // it is on its way
        files.held = []
        try await ready(player)
        #expect(isLevel(try record(second), 0, 0.5))

        player.next()
        try await ready(player)
        #expect(window.has("left cannot be played."))
        try await window.click("OK")
        try await until { !window.has("OK") }
        #expect(Told(by: player) == nil)
    }

    @Test func theNextOneIsNamedTooWhileTheCurrentOnePlaysOn() async throws {
        let player = try await open([left, right, both])
        try takeAway(right)
        player.play()
        try await ready(player)
        #expect(player.track?.name == "left" && player.isPlaying)
        #expect(told(player) == "right cannot be played.")
    }

    @Test func ofSeveralTheFirstIsNamed() async throws {
        let last = Self.tone("last", 0.2, 0.2)
        let player = try await open([left, right, both, last])
        for track in [right, both] { try takeAway(track) }
        player.play()
        try await ready(player)
        #expect(told(player) == "right and another track cannot be played.")

        try takeAway(left)
        player.next()
        try await ready(player)
        #expect(player.track?.name == "last")
        #expect(told(player) == "right and 2 other tracks cannot be played.")
    }

    @Test func itGoesOnceTheTrackCanBePlayedAfterAllAlsoAsTheNextOne() async throws {
        let player = try await open([left, right])
        try takeAway(right)
        player.play()
        try await ready(player)
        #expect(told(player) == "right cannot be played.")
        try bringBack(right)
        player.seek(to: 20)  // all are tried again after a press
        for _ in 0..<2 {
            player.next()
            try await ready(player)
        }
        #expect(Told(by: player) == nil)
    }

    @Test func itGoesWithATrackThatIsNoLongerInTheLibrary() async throws {
        let player = try await open([left, right, both])
        try takeAway(right)
        player.play()
        try await ready(player)
        #expect(told(player) == "right cannot be played.")
        try folder.run(
            "PRAGMA foreign_keys = ON; DELETE FROM tracks WHERE id = '\(right.id)'")
        try await look(player)
        #expect(Told(by: player) == nil)
    }

    // MARK: None can be played

    @Test func whenTheMusicStoppedOnlyThatIsToldUntilATrackCanBePlayedAlsoWhilePaused()
        async throws
    {
        let player = try await open([left, right])
        for track in [left, right] { try takeAway(track) }
        let window = await openWindow(for: player)
        await window.press(.space)
        try await until { window.has(none) }
        #expect(!window.has("OK"))

        // Another that cannot be played is no news.
        player.next()
        try await until { player.isOpen }
        #expect(told(player) == none && !player.isPlaying)

        for track in [left, right] { try bringBack(track) }
        player.next()
        try await until { player.isOpen }
        #expect(told(player) != none)
        #expect(!player.isPlaying)
    }

    @Test func withoutATrackToPlayTheOneThatFailedIsNamed() async throws {
        let player = try await open([left, right], selection: "favourites = 1")
        try takeAway(left)
        player.play(left.id)
        try await until { player.track == nil }
        #expect(!player.isPlaying && !player.isBroken)
        #expect(told(player) == "left cannot be played.")
    }

    // MARK: No track is at fault while the library is away

    @Test func whenTheFolderHasGoneItAloneIsNamed() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        for track in [left, right, both] { try takeAway(track) }
        try folder.removeLibrary()

        // Before the player has looked for it again.
        player.play(both.id)
        try await until { player.track == nil }
        #expect(player.refusal == .noLibrary(in: folder.url.path))
        #expect(player.cannotPlay.isEmpty && !player.isBroken)
        #expect(Told(by: player) == nil)  // it stands in the place of the track

        for track in [left, right, both] { try bringBack(track) }
        try folder.addLibrary(of: [left, right, both])
        try await look(player)
        #expect(Told(by: player) == nil)
    }

    @Test func noneIsNamedWhileTheLibraryCannotBeRead() async throws {
        let player = try await open([left, right, both])
        try takeAway(right)
        player.play()
        try await ready(player)
        #expect(told(player) == "right cannot be played.")

        try folder.removeLibrary()
        try FileManager.default.createDirectory(
            at: folder.database.appending(path: "no file"), withIntermediateDirectories: true)
        try await look(player)
        #expect(try #require(told(player)).hasPrefix("The library cannot be read: "))
    }

    /// It could not be read already when they failed, and the player had not looked yet.
    @Test func noneIsNamedOnceTheLibraryCanBeReadAgain() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)

        try folder.setReadable(false)
        for _ in 0..<2 {
            player.next()
            try await until { player.isOpen }
        }
        #expect(!logged.isEmpty)
        try await look(player)
        #expect(try #require(player.refusal).message.hasPrefix("The library cannot be read: "))
        #expect(player.cannotPlay.isEmpty)

        try folder.setReadable(true)
        try await look(player)
        #expect(player.refusal == nil)
        #expect(player.cannotPlay.map(\.name) == [])
        player.play()
        try await ready(player)
        #expect(player.isPlaying)
        #expect(told(player) == nil)
    }

    @Test func oneThatFailedWhileTheLibraryCouldBeReadIsNamedAgainAfterwards() async throws {
        let player = try await open([left, right, both])
        try takeAway(right)
        player.play()
        try await ready(player)
        try await look(player)

        try folder.setReadable(false)
        try await look(player)
        #expect(player.cannotPlay.isEmpty)
        try folder.setReadable(true)
        try await look(player)
        #expect(told(player) == "right cannot be played.")
    }

    @Test func whyTheLibraryCannotBeUsedComesAfterTheTrack() async throws {
        let player = try await open([left, right, both])
        try takeAway(right)
        player.play()
        try await ready(player)
        try folder.run("UPDATE meta SET schema_version = 5")
        try await look(player)
        let why = LibraryRefusal.otherVersion(5).message
        #expect(told(player) == "right cannot be played. \(why)")
    }

    // MARK: The log

    @Test func whatWasWrongIsLogged() async throws {
        let player = try await open([left, right])
        try takeAway(left)
        player.play()
        try await ready(player)
        #expect(logged.map(\.track) == ["left"])
        #expect(logged.allSatisfy { ($0.fault as NSError).domain.contains("avfaudio") })
    }

    /// It was heard up to there, so nothing is told of it in the window: it was not passed over.
    @Test func aFileThatBreaksOffInTheMiddleIsLoggedWhenItEndsThere() async throws {
        let tone = (0..<8 * second).map { Float(sin(Double($0) / 20) / 2) }
        let wave = TestTrack(name: "wave", sound: Noise(left: tone, right: tone))
        let player = try await open([wave, right])
        let whole = try Data(contentsOf: folder.audio(of: wave))
        try whole.prefix(whole.count * 3 / 4).write(to: folder.audio(of: wave))
        player.play()
        try await ready(player)
        #expect(logged.isEmpty)

        _ = try record(7 * second)
        try await until { player.track?.name == "right" }
        #expect(logged.map(\.track) == ["wave"])
        #expect(logged.first?.fault is Voice.BrokenOff)
        #expect(Told(by: player) == nil)
    }
}
