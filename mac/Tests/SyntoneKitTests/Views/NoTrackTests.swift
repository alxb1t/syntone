import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// Nothing to play: with the cases of `web/browser/states.spec.ts`.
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
                "Classical, 2 tracks", "Previous", "Play", "Next", "Volume", "Quit Syntone",
            ])
        #expect(window.has("Nothing in Classical · Driving"))
        #expect(window.has("Nearest with tracks"))
        #expect(window.has("Session clock 0:00:00, paused"))
        #expect(try window.part("Classical · Driving, 0 tracks").isEnabled)
        for name in ["Previous", "Play", "Next"] {
            #expect(try !window.part(name).isEnabled, "\(name)")
        }
    }

    /// Each stands where the track would.
    @Test func whenNothingMatchesEachPartStandsInItsPlace() async throws {
        let player = try await open([calm, steady], selection: nothing)
        let window = await openWindow(for: player, reducesMotion: true)
        let nearest = CGRect(x: 24, y: 336, width: 352, height: 44)
        let wider = CGRect(x: 24, y: 392, width: 352, height: 44)
        #expect(try window.place(of: "Classical · Steady, 1 track") == nearest)
        #expect(try window.place(of: "Classical, 2 tracks") == wider)
        #expect(abs(try window.place(of: "Nothing in Classical · Driving").midY - 283.5) <= 1)
        #expect(abs(try window.place(of: "Nearest with tracks").midY - 316.75) <= 1)
        #expect(try window.place(of: "Play").minY == 464)
        #expect(try window.colour(200, 340) == numbers(Tokens.Colour.accent))
        #expect(try window.colour(200, 397) == numbers(Tokens.Colour.bg2))
        #expect(try window.colour(200, 392.25) == numbers(Tokens.Colour.line2.usual))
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
        #expect(place.maxY == 436)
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
            "Volume", "Quit Syntone",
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
        for _ in 0..<4 { await window.press(.tab) }
        #expect(try window.focused() == "Not for me")
        await window.press(.space, times: 2)
        try await until { window.has("Nothing in Calm") }
        #expect(!player.isPlaying)
        await window.press(.space)
        #expect(player.track == nil)
        for _ in 0..<5 where try window.focused() != "Steady, 1 track" {
            await window.press(.tab)
        }
        #expect(try window.focused() == "Steady, 1 track")
    }

    // MARK: The empty library

    @Test func anEmptyLibrarySaysWhereTracksAreMade() async throws {
        let window = await openWindow(for: try await open([]))
        #expect(
            window.controls.map(\.name) == [
                "Everything, 0 tracks", "Previous", "Play", "Next", "Volume", "Quit Syntone",
            ])
        #expect(window.controls.filter(\.isEnabled).map(\.name) == ["Volume", "Quit Syntone"])
        #expect(window.has("Tracks are made in the web app."))
        #expect(window.has("Session clock 0:00:00, this sitting"))
        #expect(abs(try window.place(of: "No tracks yet").midY - 338) <= 1)
        #expect(abs(try window.place(of: "Tracks are made in the web app.").midY - 375) <= 1)
        #expect(try window.place(of: "Play").minY == 464)

        await window.click(at: CGPoint(x: 200, y: 46))
        #expect(!window.isPickerOpen)
        await window.press(.tab)
        try await until { try window.focused() == "Volume" }
    }

    @Test func itFillsWhileTheWindowIsOpen() async throws {
        let player = await start()  // there is not even a file
        let window = await openWindow(for: player)
        #expect(!window.has("No tracks yet"))
        try folder.addLibrary(of: [])
        try await look(player)
        try await until { window.has("No tracks yet") }

        try folder.add(calm)
        try await look(player)
        try await until { window.has("calm") }
        #expect(window.has("Everything, 1 track"))
        #expect(!player.isPlaying)
        await window.press(.space)
        #expect(player.isPlaying)
    }

    /// It stands where the track would, with the whole path, and all else as in an empty library.
    @Test func aFolderWithoutALibraryIsNamedInThePlaceOfTheTrack() async throws {
        let window = await openWindow(for: await start())
        let told = "There is no library in \(folder.url.path)."
        #expect(window.has(told))
        #expect(!window.has("No tracks yet") && !window.has("Tracks are made in the web app."))
        #expect(window.parts.count { $0.value.contains(told) || $0.name.contains(told) } == 1)
        let place = try window.place(of: told)
        #expect(place.minY > 275 && place.maxY < 464 && place.minX >= 24 && place.maxX <= 376)
        #expect(
            window.controls.map(\.name) == [
                "Everything, 0 tracks", "Previous", "Play", "Next", "Volume", "Quit Syntone",
            ])
        #expect(window.controls.filter(\.isEnabled).map(\.name) == ["Volume", "Quit Syntone"])
    }

    @Test func aLongNameGrowsUpwardsHereToo() async throws {
        let (category, mood) = (Long.category, Long.mood)
        try folder.addLibrary(of: [left, right])
        try folder.setKinds(categories: ["Electronic", category], moods: ["Calm", mood])
        try folder.run("UPDATE player SET category = '\(category)', mood = '\(mood)'")
        let window = await openWindow(for: await start())
        let title = try window.place(of: "Nothing in \(category) · \(mood)")
        #expect(title.height > 50)
        #expect(title.minX == 24 && title.maxX <= 376)
        #expect(try window.place(of: "Play").minY == 464)
    }
}
