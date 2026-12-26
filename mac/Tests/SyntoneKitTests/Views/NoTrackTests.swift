import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// Nothing to play: the frames 04 and 05, with the cases of `web/browser/states.spec.ts`.
@MainActor @Suite final class NoTrackTests: WindowSuite {
    private let calm = PlayerSuite.tone("calm", 0.5, 0, category: "Classical")
    private let steady = PlayerSuite.tone("steady", 0, 0.5, category: "Classical", mood: "Steady")
    private let nothing = "category = 'Classical', mood = 'Driving'"

    @Test func whenNothingMatchesTheNearestAndTheWiderSelectionAreOffered() async throws {
        let player = try await open([calm, steady, left], selection: nothing)
        let window = await openWindow(for: player)
        #expect(
            window.controls.map(\.name) == [
                "Classical · Driving, 0 tracks", "Classical · Steady, 1 track",
                "Classical, 2 tracks", "Previous", "Play", "Next", "Volume",
            ])
        #expect(window.has("Nothing in Classical · Driving"))
        #expect(window.has("Nearest with tracks"))
        #expect(window.has("Session clock 0:00:00, paused"))
        #expect(try window.part("Classical · Driving, 0 tracks").isEnabled)
        for name in ["Previous", "Play", "Next"] {
            #expect(try !window.part(name).isEnabled, "\(name)")
        }
    }

    /// The numbers are those of frame 04.
    @Test func whenNothingMatchesItLooksAsInTheFrame() async throws {
        let player = try await open([calm, steady], selection: nothing)
        let window = await openWindow(for: player, reducesMotion: true)
        let nearest = CGRect(x: 24, y: 436, width: 352, height: 44)
        let wider = CGRect(x: 24, y: 492, width: 352, height: 44)
        #expect(try window.place(of: "Classical · Steady, 1 track") == nearest)
        #expect(try window.place(of: "Classical, 2 tracks") == wider)
        #expect(abs(try window.place(of: "Nothing in Classical · Driving").midY - 383.5) <= 1)
        #expect(abs(try window.place(of: "Nearest with tracks").midY - 416.75) <= 1)
        #expect(try window.place(of: "Play").minY == 564)
        #expect(try window.colour(200, 440) == numbers(Tokens.Colour.accent))
        #expect(try window.colour(200, 497) == numbers(Tokens.Colour.bg2))
        #expect(try window.colour(200, 492.25) == numbers(Tokens.Colour.line2))
    }

    @Test(arguments: [("Classical · Steady, 1 track", "steady"), ("Classical, 2 tracks", "calm")])
    func onePressOnAnOfferChoosesItAndPlaysIt(offer: String, track: String) async throws {
        let player = try await open([calm, steady], selection: nothing)
        let window = await openWindow(for: player)
        try await window.click(offer)
        #expect(player.isPlaying)
        #expect(window.has(offer))
        #expect(window.has(track))
        #expect(!window.has("Nearest with tracks"))
        try await saved(player)
        #expect(
            try folder.value("SELECT mood FROM player") == (track == "steady" ? "Steady" : nil))
    }

    @Test func thePickerLeadsOutOfItInTwoClicks() async throws {
        let player = try await open([calm, steady], selection: nothing)
        let window = await openWindow(for: player)
        try await window.click("Classical · Driving, 0 tracks")
        let on = try window.part("Classical, Driving, 0 tracks")
        #expect(on.value == "1" && !on.isEnabled)
        try await window.click("Any, Calm, 1 track")
        #expect(window.has("calm"))
        #expect(!player.isPlaying)
    }

    /// The nearest and the wider one are the same here.
    @Test func favouritesWithoutALikeOfferEverything() async throws {
        let player = try await open([calm, steady], selection: "favourites = 1")
        let window = await openWindow(for: player)
        #expect(window.has("Favourites, 0 tracks"))
        #expect(window.has("Nothing in Favourites"))
        #expect(
            window.controls.map(\.name).prefix(3) == [
                "Favourites, 0 tracks", "Everything, 2 tracks", "Previous",
            ])
        let place = try window.place(of: "Everything, 2 tracks")
        #expect(place.maxY == 536)
        try await until {
            try window.colour(200, place.minY + 4) == numbers(Tokens.Colour.accent)
        }
    }

    @Test func tabLeadsToWhatThereIsToDoAndNothingElsePlays() async throws {
        let player = try await open([calm, steady], selection: nothing)
        let window = await openWindow(for: player)
        for key in [TestWindow.Key.space, .left, .right, .like] { await window.press(key) }
        #expect(player.track == nil && !player.isPlaying)
        #expect(window.beeps == 0)
        let controls = [
            "Classical · Driving, 0 tracks", "Classical · Steady, 1 track", "Classical, 2 tracks",
            "Volume",
        ]
        for name in controls + controls.prefix(2) {
            await window.press(.tab)
            try await until { try window.focused() == name }
        }
        await window.press(.enter)
        #expect(player.track?.name == "steady")
        #expect(player.isPlaying)
    }

    @Test func theLastTrackOfTheSelectionIsRemovedAndTheNextIsTwoKeysAway() async throws {
        let player = try await open([calm, steady], selection: "mood = 'Calm'")
        let window = await openWindow(for: player)
        await window.press(.space)
        for _ in 0..<7 { await window.press(.tab) }
        #expect(try window.focused() == "Not for me")
        await window.press(.space, times: 2)
        try await until { window.has("Nothing in Calm") }
        #expect(!player.isPlaying)
        await window.press(.space)
        #expect(player.track == nil)
        for _ in 0..<4 where try window.focused() != "Steady, 1 track" {
            await window.press(.tab)
        }
        #expect(try window.focused() == "Steady, 1 track")
    }

    // MARK: The empty library

    @Test func anEmptyLibrarySaysWhereTracksAreMade() async throws {
        let window = await openWindow(for: try await open([]))
        #expect(
            window.controls.map(\.name) == [
                "Everything, 0 tracks", "Previous", "Play", "Next", "Volume",
            ])
        #expect(window.controls.filter(\.isEnabled).map(\.name) == ["Volume"])
        #expect(window.has("Tracks are made in the web app."))
        #expect(window.has("Session clock 0:00:00, this sitting"))
        // The numbers are those of frame 05.
        #expect(abs(try window.place(of: "No tracks yet").midY - 438) <= 1)
        #expect(abs(try window.place(of: "Tracks are made in the web app.").midY - 475) <= 1)
        #expect(try window.place(of: "Play").minY == 564)

        await window.click(at: CGPoint(x: 200, y: 66))
        #expect(!window.isPickerOpen)
        await window.press(.tab)
        try await until { try window.focused() == "Volume" }
    }

    @Test func itFillsWhileTheWindowIsOpen() async throws {
        let player = await start()  // there is not even a file
        let window = await openWindow(for: player)
        #expect(window.has("No tracks yet"))
        try folder.addLibrary(of: [])
        try await look(player)
        #expect(window.has("No tracks yet"))

        try folder.add(calm)
        try await look(player)
        try await until { window.has("calm") }
        #expect(window.has("Everything, 1 track"))
        #expect(!player.isPlaying)
        await window.press(.space)
        #expect(player.isPlaying)
    }

    @Test func aLongNameGrowsUpwardsHereToo() async throws {
        let (category, mood) = ("Contemporary orchestral music", "Contemplative and slow")
        try folder.addLibrary(of: [left, right])
        try folder.setKinds(categories: ["Electronic", category], moods: ["Calm", mood])
        try folder.run("UPDATE player SET category = '\(category)', mood = '\(mood)'")
        let window = await openWindow(for: await start())
        let title = try window.place(of: "Nothing in \(category) · \(mood)")
        #expect(title.height > 50)
        #expect(title.minX == 24 && title.maxX <= 376)
        #expect(try window.place(of: "Play").minY == 564)
    }
}
