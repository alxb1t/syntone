import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// Closing the window and opening it again. What macOS does then, the Dock and the front, is only asked for
/// here: whoever sits at this Mac would see it.
@MainActor @Suite final class PresenceTests: WindowSuite {
    /// What was asked of macOS, one after the other.
    private var asked: [String] = []
    private var presence: Presence?

    private func openWindow(playing tracks: [TestTrack]) async throws -> (Player, TestWindow) {
        let player = try await open(tracks)
        let window = await openWindow(for: player)
        presence = Presence(
            of: window.window,
            on: Desktop(
                showInDock: { [weak self] in self?.asked.append($0 ? "in the Dock" : "not there") },
                comeToFront: { [weak self] in self?.asked.append("to the front") },
                giveWay: { [weak self] in self?.asked.append("gives way") }))
        return (player, window)
    }

    /// By what Cmd-W and the red button call.
    private func close(_ window: TestWindow, by way: Way) {
        switch way {
        case .key: window.window.performClose(nil)
        case .button: window.window.standardWindowButton(.closeButton)?.performClick(nil)
        }
    }

    enum Way: CaseIterable { case key, button }

    @Test(arguments: Way.allCases)
    func withItsWindowClosedTheAppIsNotInTheDockAndTheMusicGoesOn(way: Way) async throws {
        let (player, window) = try await openWindow(playing: [left, right])
        player.play()
        try await ready(player)
        _ = try record(second)

        close(window, by: way)
        #expect(!window.window.isVisible)
        #expect(asked == ["not there", "gives way"])
        #expect(player.isPlaying)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
    }

    @Test func itOpensAgainAsItWasWithThePickerShut() async throws {
        let (player, window) = try await openWindow(playing: [left, right])
        player.next()
        player.play()
        try await ready(player)
        _ = try record(second)
        let place = player.place
        window.window.setFrameOrigin(CGPoint(x: -4321, y: -1234))
        try await window.click("Not for me")
        try await window.click("Everything, 2 tracks")
        try await until { window.isPickerOpen }

        close(window, by: .key)
        asked = []
        presence?.open()
        await window.rest()

        #expect(window.window.isVisible)
        #expect(asked == ["in the Dock", "to the front"])
        #expect(window.window.frame.origin == CGPoint(x: -4321, y: -1234))
        try await until { !window.isPickerOpen }
        #expect(!window.has("Remove?"))
        #expect(window.has("right") && window.has("Pause"))
        #expect(player.place == place)
    }

    /// The last question is asked before the window closes: with the picker open it would be none.
    @Test func aQuestionDoesNotWaitInAClosedWindow() async throws {
        let (player, window) = try await openWindow(playing: [left, right])
        try await window.click("Not for me")
        #expect(window.has("Remove?"))
        close(window, by: .button)
        presence?.open()
        try await until { window.has("Not for me") }
        try await window.click("Not for me")
        #expect(player.track?.name == "left")
    }

    @Test func openingWhatIsOpenOnlyBringsItToTheFront() async throws {
        let (_, window) = try await openWindow(playing: [left, right])
        try await window.click("Everything, 2 tracks")
        presence?.open()
        await window.rest()
        #expect(asked == ["in the Dock", "to the front"])
        #expect(window.isPickerOpen)
    }

    /// macOS brings an app that it starts to the front by itself, unless it was asked not to.
    @Test func atTheStartItDoesNotPushItselfToTheFront() async throws {
        let (_, window) = try await openWindow(playing: [left, right])
        window.window.close()
        asked = []
        presence?.begin()
        #expect(window.window.isVisible)
        #expect(asked == ["in the Dock"])
    }

    @Test func aWindowThatIsInTheDockComesOutOfIt() {
        final class Small: NSWindow {
            var isSmall = true
            override var isMiniaturized: Bool { isSmall }
            override func deminiaturize(_ sender: Any?) { isSmall = false }
            override func makeKeyAndOrderFront(_ sender: Any?) {}
        }
        let window = Small()
        let desktop = Desktop(showInDock: { _ in }, comeToFront: {}, giveWay: {})
        Presence(of: window, on: desktop).open()
        #expect(!window.isMiniaturized)
    }
}
