import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The item in the menu bar and what is under it: `docs/design/spec.md`, section 5.5. Its place in the menu
/// bar is the test's own, for whoever sits at this Mac would see the real one.
@MainActor @Suite final class MenuBarTests: WindowSuite {
    typealias Key = TestWindow.Key

    /// The menu bar, as far as the app sees it.
    private final class TestPlace: MenuBarPlace {
        var content: () -> PopoverContent = { fatalError("nothing was put under it") }
        private(set) var popover: TestWindow?
        /// So many times it was asked to close it.
        private(set) var closed = 0

        /// What a click on the item does.
        func click() async {
            popover = TestWindow(popover: content())
            await popover?.rest()
        }

        func closePopover() {
            closed += 1
            popover?.close()
            popover = nil
        }
    }

    private let place = TestPlace()
    private var menuBar: MenuBar?
    /// What was asked of the app.
    private var asked: [String] = []

    private func openPopover(for player: Player) async throws -> TestWindow {
        menuBar = MenuBar(
            for: player, in: place, open: { [weak self] in self?.asked.append("open") },
            quit: { [weak self] in self?.asked.append("quit") })
        await place.click()
        return try #require(place.popover)
    }

    /// The numbers are those of frame 06, from the corner of the popover.
    @Test func eachPartStandsInItsPlaceAndHasItsSize() async throws {
        let popover = try await openPopover(for: try await open([left, right]))
        #expect(popover.window.frame.size == CGSize(width: 320, height: 233))
        let places = [
            ("Play", CGRect(x: 17, y: 69, width: 44, height: 44)),
            ("Next", CGRect(x: 69, y: 69, width: 44, height: 44)),
            ("Like", CGRect(x: 259, y: 69, width: 44, height: 44)),
            ("Pulse", CGRect(x: 65, y: 127, width: 238, height: 32)),
            ("Off", CGRect(x: 68, y: 130, width: 56.5, height: 26)),
            ("High", CGRect(x: 243.5, y: 130, width: 56.5, height: 26)),
        ]
        for (name, expected) in places {
            let place = try popover.place(of: name)
            #expect(place == expected, "\(name)")
        }
        #expect(try popover.place(of: "left").minX == 17)
        // Under the line, one at each side.
        #expect(try popover.place(of: "Open Syntone").minX == 17)
        #expect(try popover.place(of: "Quit").maxX == 303)
        #expect(try popover.place(of: "Quit").minY == 188)
    }

    @Test func voiceOverReadsAllThatIsSeenAndNothingTwice() async throws {
        let popover = try await openPopover(for: try await open([left, right]))
        // The first one is the view that has them all.
        let read = popover.parts.dropFirst().map {
            "\($0.role) \($0.name.isEmpty ? $0.value : $0.name)"
        }
        #expect(
            read == [
                "AXGroup ", "AXHeading left", "AXStaticText Electronic · Calm", "AXButton Play",
                "AXButton Next", "AXCheckBox Like", "AXGroup Pulse", "AXCheckBox Off",
                "AXCheckBox Low", "AXCheckBox Medium", "AXCheckBox High", "AXButton Open Syntone",
                "AXButton Quit",
            ])
    }

    @Test func itPlaysAndPausesAndGoesOnAndLikesAndSetsThePulse() async throws {
        let player = try await open([left, right])
        let popover = try await openPopover(for: player)
        try await popover.click("Play")
        #expect(player.isPlaying)
        try await popover.click("Next")
        #expect(popover.has("right"))
        try await popover.click("Like")
        #expect(player.track?.isLiked == true)
        #expect(try popover.part("Like").value == "1")
        try await popover.click("High")
        #expect(player.pulse == .high)
        try await popover.click("Pause")
        #expect(!player.isPlaying)
        #expect(place.closed == 0)
        #expect(asked.isEmpty)
    }

    @Test func openSyntoneAndQuitCloseItAndAskTheApp() async throws {
        let player = try await open([left, right])
        try await openPopover(for: player).click("Open Syntone")
        #expect(asked == ["open"])
        #expect(place.closed == 1)
        try await openPopover(for: player).click("Quit")
        #expect(asked == ["open", "quit"])
        #expect(place.closed == 2)
    }

    @Test func theKeysAreThoseOfTheWindow() async throws {
        let player = try await open([left, right])
        let popover = try await openPopover(for: player)
        await popover.press(.space)
        #expect(player.isPlaying)
        await popover.press(.right)
        #expect(player.track?.name == "right")
        await popover.press(.like)
        #expect(player.track?.isLiked == true)
        await popover.press(Key.steps[2])
        #expect(player.pulse == .medium)
        #expect(popover.beeps == 0)

        await popover.press(.escape)
        #expect(place.closed == 1)
        #expect(popover.beeps == 0)
    }

    @Test func tabReachesEachControlAndShowsWhereItIs() async throws {
        let popover = try await openPopover(for: try await open([left, right]))
        #expect(try popover.focused() == nil)
        var reached: [String?] = []
        for _ in 0..<9 {
            await popover.press(.tab)
            reached.append(try popover.focused())
        }
        #expect(
            reached == [
                "Play", "Next", "Like", "Off", "Low", "Medium", "High", "Open Syntone", "Quit",
            ])
        await popover.press(.space)
        #expect(asked == ["quit"])
    }

    // MARK: With nothing to play

    @Test func whenNothingMatchesItSaysSoAndOnlyOpensAndQuits() async throws {
        let player = try await open([left, right], selection: "favourites = 1")
        let popover = try await openPopover(for: player)
        #expect(popover.has("Nothing in Favourites"))
        #expect(popover.has("0 tracks"))
        #expect(
            popover.controls.filter(\.isEnabled).map(\.name) == ["Open Syntone", "Quit"])
        #expect(popover.controls.map(\.name) == ["Play", "Next", "Open Syntone", "Quit"])
    }

    @Test func inAnEmptyLibraryItSaysWhereTracksComeFrom() async throws {
        let popover = try await openPopover(for: await start())
        #expect(popover.has("No tracks yet"))
        #expect(popover.has("Tracks are made in the web app."))
    }

    @Test func aLibraryThatCannotBeUsedIsTold() async throws {
        try folder.addLibrary(of: [left])
        try folder.run("UPDATE meta SET schema_version = 4")
        let popover = try await openPopover(for: await start())
        #expect(popover.has(LibraryRefusal.otherVersion(4).message))
        #expect(popover.controls.filter(\.isEnabled).map(\.name) == ["Open Syntone", "Quit"])
    }

    /// The window that would tell it may be closed. The popover grows for it, and moves nothing above.
    @Test func whatWasNotSavedIsToldHereToo() async throws {
        let player = try await open([left, right])
        let popover = try await openPopover(for: player)
        try folder.run("UPDATE meta SET schema_version = 4")
        let height = popover.window.frame.height
        try await popover.click("Like")
        let told = "left was not saved. \(LibraryRefusal.otherVersion(4).message)"
        try await until { popover.has(told) }
        try await until { popover.window.frame.height > height }
        try await popover.click("OK")
        try await until { !popover.has(told) }
        try await until { popover.window.frame.height == height }
    }

    /// It is made anew each time, for macOS shows no focus in a popover that has just opened.
    @Test func openedAgainItHasNoFocusFromBefore() async throws {
        let player = try await open([left, right])
        let first = try await openPopover(for: player)
        await first.press(.tab, times: 2)
        #expect(try first.focused() == "Next")
        place.closePopover()
        await place.click()
        #expect(try place.popover?.focused() == nil)
    }

    // MARK: The image of the item

    /// Those of the small icon, which is drawn on 1024 × 1024, and no line under them.
    @Test func theImageHasTheBarsOfTheSmallIcon() throws {
        let drawing = try String(
            contentsOf: MusicFolder.repository.appending(path: "docs/design/icon/icon-small.svg"),
            encoding: .utf8)
        let bars = drawing.matches(
            of: /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" rx="64"/
        ).map { match in
            let numbers = [match.1, match.2, match.3, match.4].map { Double($0)! / 64 }
            return CGRect(x: numbers[0], y: numbers[1], width: numbers[2], height: numbers[3])
        }
        #expect(bars.sorted { $0.minX < $1.minX } == MenuBarIcon.bars)
    }

    /// macOS colours it, for a light menu bar and for a dark one.
    @Test func theImageIsATemplateAndSaysWhatItIs() {
        #expect(MenuBarIcon.image.isTemplate)
        #expect(MenuBarIcon.image.size == CGSize(width: 16, height: 16))
        #expect(MenuBarIcon.image.accessibilityDescription == "syntone")
    }
}
