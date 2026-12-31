import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The item in the menu bar and the window under it: `docs/design/spec.md`, section 5.5. The real menu bar is in
/// no test, for whoever sits at this Mac would see it.
@MainActor @Suite final class MenuBarTests: WindowSuite {
    private func openInPlace(playing tracks: [TestTrack]) async throws -> (
        Player, TestWindow, NoMenuBar
    ) {
        let player = try await open(tracks)
        let window = await openWindow(for: player)
        let place = NoMenuBar(for: try #require(window.window as? PlayerWindow))
        return (player, window, place)
    }

    @Test func withItsWindowClosedTheMusicGoesOn() async throws {
        let (player, window, place) = try await openInPlace(playing: [left, right])
        player.play()
        try await ready(player)
        _ = try record(second)
        await window.press(.escape)
        #expect(!window.window.isVisible)
        #expect(player.isPlaying)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        withExtendedLifetime(place) {}
    }

    @Test func itOpensAgainAsItWasWithThePickerShut() async throws {
        let (player, window, place) = try await openInPlace(playing: [left, right])
        player.next()
        try await window.click("Everything, 2 tracks")
        try await until { window.isPickerOpen }
        place.close()
        #expect(!window.window.isVisible)
        place.open()
        #expect(window.window.isVisible)
        try await until { !window.isPickerOpen }
        #expect(window.has("right"))
    }

    /// The last question is asked before the window closes: with the picker open it would be none.
    @Test func aQuestionDoesNotWaitInAClosedWindow() async throws {
        let (player, window, place) = try await openInPlace(playing: [left, right])
        try await window.click("Not for me")
        #expect(window.has("Remove?"))
        place.close()
        place.open()
        try await until { window.has("Not for me") }
        try await window.click("Not for me")
        #expect(player.track?.name == "left")
    }

    /// Space plays then, and presses nothing.
    @Test func openedAgainItShowsNoFocusFromBefore() async throws {
        let (player, window, place) = try await openInPlace(playing: [left, right])
        await window.press(.tab, times: 3)
        #expect(try window.focused() == "Like")
        place.close()
        place.open()
        try await until { try window.focused() == nil }
        await window.press(.space)
        #expect(player.isPlaying)
        #expect(player.track?.isLiked == false)
    }

    @Test func quitIsPressedByTheMouseAndByTheKeyboard() async throws {
        let (_, window, place) = try await openInPlace(playing: [left, right])
        try await window.click("Quit Syntone")
        #expect(window.quits == 1)
        await window.press(.space)  // the player's, after a click
        #expect(window.quits == 1)
        for _ in 0..<9 where try window.focused() != "Quit Syntone" { await window.press(.tab) }
        #expect(try window.focused() == "Quit Syntone")
        await window.press(.enter)
        #expect(window.quits == 2)
        withExtendedLifetime(place) {}
    }

    // MARK: Where the window stands

    /// As on a screen of 1512 × 982 with a menu bar of 33.
    @Test(arguments: [
        (1000.0, 800.0),  // the middle of the item: under it
        (1490.0, 1106.0),  // at the right edge
        (20.0, 6.0),  // and at the left one
    ])
    func itStandsUnderItsItemAndOnTheScreen(middle: Double, x: Double) {
        let item = CGRect(x: middle - 11, y: 949, width: 22, height: 33)
        let screen = CGRect(x: 0, y: 0, width: 1512, height: 949)
        let origin = UnderTheItem.origin(of: PlayerWindow.size, under: item, on: screen)
        #expect(origin == CGPoint(x: x, y: 949 - 6 - 600))
    }

    /// The second one is to the left of the first and higher.
    @Test func itStandsOnTheScreenOfItsItem() {
        let origin = UnderTheItem.origin(
            of: PlayerWindow.size, under: CGRect(x: -900, y: 1400, width: 22, height: 24),
            on: CGRect(x: -1920, y: 320, width: 1920, height: 1080))
        #expect(origin == CGPoint(x: -1089, y: 794))
    }

    // MARK: The image of the item

    /// As the items of macOS, which are 16 to 18 high.
    @Test func theImageIsAsHighAsTheOthersAndEachEdgeIsSharp() {
        let bars = MenuBarIcon.bars
        let all = bars.reduce(CGRect.null) { $0.union($1) }
        #expect(all.height == 16)
        #expect(all.midX == MenuBarIcon.size.width / 2 && all.midY == MenuBarIcon.size.height / 2)
        for bar in bars { #expect(bar == bar.integral) }
        #expect(bars.map(\.height) == [10, 16, 10])
    }

    /// macOS colours it, for a light menu bar and for a dark one.
    @Test func theImageIsATemplateAndSaysWhatItIs() {
        #expect(MenuBarIcon.image.isTemplate)
        #expect(MenuBarIcon.image.accessibilityDescription == "Syntone")
    }
}
