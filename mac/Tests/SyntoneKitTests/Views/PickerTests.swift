import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The picker, with the cases of the web app: `web/browser/picker.spec.ts`.
@MainActor @Suite final class PickerTests: WindowSuite {
    typealias Key = TestWindow.Key

    private let steady = PlayerSuite.tone("steady", 0, 0.5, mood: "Steady")
    private let cinematic = PlayerSuite.tone("cinematic", 0.3, 0.3, category: "Cinematic")

    @Test func twoClicksChangeWhatIsPlayed() async throws {
        let player = try await open([left, steady, cinematic])
        player.play()
        let window = await openWindow(for: player)
        #expect(!window.isPickerOpen)
        try await window.click("Everything, 3 tracks")
        #expect(window.isPickerOpen)
        try await window.click("Any, Steady, 1 track")
        #expect(!window.isPickerOpen)
        #expect(window.has("Steady, 1 track"))
        #expect(player.track?.name == "steady")
        #expect(player.isPlaying)
        try await saved(player)
        #expect(try folder.value("SELECT mood FROM player") == "Steady")
    }

    @Test func theOneThatIsOnOnlyClosesIt() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let database = try folder.watch()
        try await window.click("Everything, 2 tracks")
        try await window.click("Any, any mood, 2 tracks")
        #expect(!window.isPickerOpen)
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        try await saved(player)
        #expect(try !database.sawAWrite())
    }

    @Test func eachCellSaysItsCategoryItsMoodItsCountAndHowItIs() async throws {
        let liked = Self.tone("liked", 0, 0.5, mood: "Steady")
        let player = try await open([left, liked, cinematic])
        player.setLiked(true, of: liked.id)
        player.choose(.tracks(category: "Electronic", mood: "Calm"))
        let window = await openWindow(for: player)
        try await window.click("Electronic · Calm, 1 track")

        let controls = window.controls
        #expect(controls.first?.name == "Electronic · Calm, 1 track")
        #expect(controls.first?.value == "expanded")
        let cells = controls.dropFirst()
        #expect(
            cells.map(\.name) == [
                "Favourites, 1 track",
                "Any, any mood, 3 tracks", "Any, Calm, 2 tracks", "Any, Steady, 1 track",
                "Any, Driving, 0 tracks",
                "Electronic, any mood, 2 tracks", "Electronic, Calm, 1 track",
                "Electronic, Steady, 1 track", "Electronic, Driving, 0 tracks",
                "Classical, any mood, 0 tracks", "Classical, Calm, 0 tracks",
                "Classical, Steady, 0 tracks", "Classical, Driving, 0 tracks",
                "Cinematic, any mood, 1 track", "Cinematic, Calm, 1 track",
                "Cinematic, Steady, 0 tracks", "Cinematic, Driving, 0 tracks",
            ])
        #expect(cells.allSatisfy { $0.role == "AXCheckBox" })
        #expect(cells.filter { $0.value == "1" }.map(\.name) == ["Electronic, Calm, 1 track"])
        #expect(cells.allSatisfy { $0.isEnabled == !$0.name.hasSuffix(" 0 tracks") })

        await window.press(.escape)
        #expect(try window.part("Electronic · Calm, 1 track").value == "collapsed")
    }

    // MARK: Its keys

    @Test func byKeysAlone() async throws {
        let liked = Self.tone("liked", 0.3, 0.3, category: "Cinematic", mood: "Steady")
        let player = try await open([left, steady, liked])
        player.setLiked(true, of: liked.id)
        let window = await openWindow(for: player)
        await window.press(.tab)
        #expect(try window.focused() == "Everything, 3 tracks")
        await window.press(.enter)
        try await focus(is: "Any, any mood, 3 tracks", in: window)

        let ways: [(Key, String)] = [
            (.up, "Favourites, 1 track"),
            (.up, "Favourites, 1 track"),  // the edge
            (.down, "Any, any mood, 3 tracks"),
            (.right, "Any, Calm, 1 track"),
            (.right, "Any, Steady, 2 tracks"),
            (.right, "Any, Steady, 2 tracks"),  // nothing is driving
            (.down, "Electronic, Steady, 1 track"),
            (.down, "Cinematic, Steady, 1 track"),  // over Classical
            (.left, "Cinematic, any mood, 1 track"),  // over Calm
        ]
        for (key, name) in ways {
            await window.press(key)
            try await focus(is: name, in: window)
        }
        #expect(player.track?.name == "left")

        await window.press(.escape)
        #expect(!window.isPickerOpen)
        try await focus(is: "Everything, 3 tracks", in: window)

        await window.press(.space)
        await window.press(.up)
        await window.press(.enter)
        #expect(!window.isPickerOpen)
        try await focus(is: "Favourites, 1 track", in: window)
        #expect(player.track?.name == "liked")
        #expect(!player.isPlaying)

        // Space chooses too, where the focus shows.
        await window.press(.space)
        await window.press(.down)
        await window.press(.space)
        try await focus(is: "Everything, 3 tracks", in: window)
        #expect(!player.isPlaying)
    }

    private func focus(is name: String, in window: TestWindow) async throws {
        try await until { try window.focused() == name }
    }

    @Test func tabStaysInIt() async throws {
        let window = await openWindow(for: try await open([left, steady]))
        await window.press(.tab)
        await window.press(.enter)
        try await focus(is: "Any, any mood, 2 tracks", in: window)
        let names = [
            "Any, Calm, 1 track", "Any, Steady, 1 track", "Electronic, any mood, 2 tracks",
            "Electronic, Calm, 1 track", "Electronic, Steady, 1 track", "Any, any mood, 2 tracks",
        ]
        for name in names {
            await window.press(.tab)
            try await focus(is: name, in: window)
        }
        await window.press(.backTab, .shift)
        try await focus(is: "Electronic, Steady, 1 track", in: window)
    }

    /// It would choose at once else, and open it again.
    @Test func aKeyThatIsHeldDownOnlyOpensIt() async throws {
        let player = try await open([left, steady])
        for key in [Key.enter, .space] {
            let window = await openWindow(for: player)
            await window.press(.tab)
            await window.press(key, isHeld: true)
            #expect(window.isPickerOpen)
            #expect(!player.isPlaying)
            window.close()
        }
    }

    /// Opened by a click it shows no focus, but the arrows go from there all the same.
    @Test func afterAClickTheOtherKeysAreThePlayersAndTheCountsFollow() async throws {
        let player = try await open([left, steady])
        let window = await openWindow(for: player)
        try await window.click("Everything, 2 tracks")
        #expect(try window.focused() == nil)
        await window.press(.like)
        #expect(window.has("Favourites, 1 track"))
        await window.press(Key.steps[3])
        #expect(player.pulse == .high)
        await window.press(.space)
        #expect(player.isPlaying)
        #expect(window.isPickerOpen)

        await window.press(.right)
        try await focus(is: "Any, Calm, 1 track", in: window)
        #expect(player.track?.name == "left")
        await window.press(.enter)
        try await focus(is: "Calm, 1 track", in: window)
    }

    @Test func noKeyThatHasAMeaningBeepsWhileItIsOpen() async throws {
        let window = await openWindow(for: try await open([left, steady]))
        let open = { () async throws in
            if !window.isPickerOpen { await window.press(.space) }
            try #require(window.isPickerOpen)
        }
        await window.press(.tab)
        let keys = [Key.up, .down, .left, .right, .tab, .backTab, .enter, .space, .like, .escape]
        for key in keys + Key.steps {
            try await open()
            await window.press(key, isHeld: true)
            #expect(window.beeps == 0, "\(key)")
        }
        try await open()
        await window.press(Key(types: "x", code: 7))
        #expect(window.beeps == 1)
        await window.press(.escape)

        // Opened by a click, the space is the player's.
        await window.click(at: CGPoint(x: 200, y: 46))
        await window.press(.space, isHeld: true)
        #expect(window.isPickerOpen)
        #expect(window.beeps == 1)
    }

    // MARK: Nothing under it can be pressed

    @Test func aClickBesideItClosesItAndPressesNothing() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let places = [
            CGPoint(x: 288, y: 500),  // Next
            CGPoint(x: 200, y: 564),  // the volume
            CGPoint(x: 46, y: 426),  // Like
            CGPoint(x: 200, y: 72),  // between the control and the panel
            CGPoint(x: 8, y: 300),  // left of it
            CGPoint(x: 200, y: 12),  // above the control
        ]
        for place in places {
            for times in 1...2 {
                try await window.click("Everything, 2 tracks")
                #expect(window.isPickerOpen, "\(place)")
                await window.click(at: place, times: times)
                #expect(!window.isPickerOpen, "\(place)")
            }
        }
        #expect(player.track?.name == "left")
        #expect(player.track?.isLiked == false)
        #expect(player.volume == 100)
        // The next click there is one like any other.
        await window.click(at: places[0])
        #expect(player.track?.name == "right")
    }

    @Test func aClickOnItsControlClosesItAndADoubleClickOnlyOpensIt() async throws {
        let window = await openWindow(for: try await open([left, right]))
        try await window.click("Everything, 2 tracks")
        try await window.click("Everything, 2 tracks")
        #expect(!window.isPickerOpen)
        try await window.click("Everything, 2 tracks", times: 2)
        #expect(window.isPickerOpen)
        // Between the cells nothing happens.
        await window.click(at: CGPoint(x: 60, y: 153))
        #expect(window.isPickerOpen)
    }

    /// Where the cell was there is Play then.
    @Test func aDoubleClickOnACellPressesNothingUnderIt() async throws {
        let player = try await openMany()
        let window = await openWindow(for: player)
        let play = try window.place(of: "Play")
        try await window.click("Everything, 40 tracks")
        let cell = try window.place(of: "Category 6, Mood 0, 1 track")
        #expect(play.contains(CGPoint(x: cell.midX, y: cell.midY)))
        try await window.click("Category 6, Mood 0, 1 track", times: 2)
        #expect(player.selection == .tracks(category: "Category 6", mood: "Mood 0"))
        #expect(!player.isPlaying)
    }

    @Test func theMouseBrightensNothingUnderIt() async throws {
        let window = await openWindow(
            for: try await open([left, right]), reducesMotion: true)
        try await window.click("Everything, 2 tracks")
        let next = CGPoint(x: 288, y: 480)  // in the button, above its icon
        let atRest = try window.colour(next.x, next.y)
        try await window.move(to: next)
        #expect(try window.colour(next.x, next.y) == atRest)
        await window.press(.escape)
        try await window.move(to: next)
        try await until { try window.colour(next.x, next.y) == numbers(Tokens.Colour.bg3) }
    }

    @Test func voiceOverFindsNothingButThePickerAndItsControl() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let next = try window.part("Next")
        try await window.click("Everything, 2 tracks")
        let hidden = [
            "left", "Pulse off", "Like", "Not for me", "Previous", "Play", "Next", "Volume",
            "Session clock 0:00:00, paused",
        ]
        for name in hidden { #expect(!window.has(name), "\(name)") }
        _ = next.press()  // VoiceOver may still be there
        #expect(player.track?.name == "left")

        #expect(try window.part("Any, Calm, 2 tracks").press())
        await window.rest()
        #expect(!window.isPickerOpen)
        for name in hidden { #expect(window.has(name == "left" ? "right" : name), "\(name)") }
    }

    @Test func voiceOverGoesWithTheKeyboard() async throws {
        let window = await openWindow(for: try await open([left, steady]))
        let focused = { window.controls.filter(\.isFocused).map(\.name) }
        await window.press(.tab)
        #expect(focused() == ["Everything, 2 tracks"])
        await window.press(.enter)
        try await until { focused() == ["Any, any mood, 2 tracks"] }
        await window.press(.down)
        try await until { focused() == ["Electronic, any mood, 2 tracks"] }
        await window.press(.escape)
        try await until { focused() == ["Everything, 2 tracks"] }
    }

    @Test func itCallsOffTheQuestionWhetherToRemoveTheTrack() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        for _ in 0..<4 { await window.press(.tab) }
        await window.press(.space)
        #expect(window.has("Remove?"))
        for _ in 0..<3 { await window.press(.backTab, .shift) }
        await window.press(.space)
        #expect(window.isPickerOpen)
        await window.press(.enter)  // Esc calls it off by itself
        #expect(!window.isPickerOpen)
        #expect(window.has("Not for me"))
        #expect(names(player) == ["left", "right"])
    }

    // MARK: The library may change meanwhile

    @Test func aCellThatIsEmptiedKeepsTheFocus() async throws {
        let player = try await open([left, steady])
        let window = await openWindow(for: player)
        player.setLiked(true, of: left.id)
        await window.press(.tab)
        await window.press(.enter)
        await window.press(.up)
        try await focus(is: "Favourites, 1 track", in: window)
        await window.press(.like)
        try await focus(is: "Favourites, 0 tracks", in: window)
        #expect(try !window.part("Favourites, 0 tracks").isEnabled)
        await window.press(.enter)
        #expect(window.isPickerOpen)
        await window.press(.down)
        try await focus(is: "Any, any mood, 2 tracks", in: window)
    }

    /// Without its ring, for a click opened it, and the arrows go on from it all the same.
    @Test func theCountsFollowWhatTheOtherAppDoes() async throws {
        let player = try await open([left, steady, cinematic], selection: "mood = 'Steady'")
        let window = await openWindow(for: player)
        try await window.click("Steady, 1 track")
        try folder.add(Self.tone("new", 0, 0, category: "Classical", mood: "Driving"))
        try folder.delete(steady)
        try await look(player)
        try await until { window.has("Classical, Driving, 1 track") }
        #expect(window.has("Any, Steady, 0 tracks"))
        #expect(window.has("Steady, 0 tracks"))
        await window.press(.left)
        try await focus(is: "Any, Calm, 2 tracks", in: window)
    }

    @Test func aLibraryThatIsEmptiedClosesIt() async throws {
        let player = try await open([left])
        let window = await openWindow(for: player)
        try await window.click("Everything, 1 track")
        try folder.delete(left)
        try await look(player)
        try await until { !window.isPickerOpen }
        // What is there of it plays on.
        #expect(window.has("left"))
        try await window.click("Next")
        try await until { window.has("No tracks yet") }
        try folder.add(right)
        try await look(player)
        try await until { window.has("right") }
        #expect(!window.isPickerOpen)
    }

    /// Its disk is away, or its categories are fewer now. The rows of before may be asked for once more.
    @Test(arguments: [true, false])
    func aLibraryThatGoesAwayWhileItIsOpenClosesIt(isWhole: Bool) async throws {
        let player = try await open([left, cinematic])
        player.play()
        try await ready(player)
        _ = try record(second)
        let window = await openWindow(for: player)
        try await window.click("Everything, 2 tracks")
        try await until { window.isPickerOpen }

        if isWhole {
            try folder.removeLibrary()
        } else {
            try folder.run(
                """
                DELETE FROM verdicts; DELETE FROM tracks;
                DELETE FROM categories; DELETE FROM moods
                """)
        }
        try await look(player)
        try await until { !window.isPickerOpen }
        #expect(player.library.categories.isEmpty)
        #expect(player.isPlaying)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
    }

    // MARK: Its looks

    @Test func eachPartStandsInItsPlace() async throws {
        let window = await openWindow(for: try await open([left, right]))
        try await window.click("Everything, 2 tracks")
        let places = [
            ("Selection", CGRect(x: 16, y: 76, width: 368, height: 306)),
            ("Favourites, 0 tracks", CGRect(x: 25, y: 85, width: 350, height: 48)),
            ("Any, any mood, 2 tracks", CGRect(x: 137, y: 169, width: 56.5, height: 48)),
            ("Cinematic, Driving, 0 tracks", CGRect(x: 318.5, y: 325, width: 56.5, height: 48)),
        ]
        for (name, expected) in places {
            #expect(try window.place(of: name) == expected, "\(name)")
        }
    }

    /// With Increase Contrast a hairline is an edge that is seen, and an empty cell loses half as much:
    /// `docs/design/spec.md`, section 3.
    @Test(arguments: [false, true])
    func itsEdgesAndItsEmptyCellsAnswerIncreaseContrast(increasesContrast: Bool) async throws {
        let window = await openWindow(
            for: try await open([left, right]), increasesContrast: increasesContrast)
        try await window.click("Everything, 2 tracks")
        let line = Tokens.Colour.line
        let edge = numbers(increasesContrast ? line.withMoreContrast : line.usual)
        #expect(edge == numbers(increasesContrast ? Tokens.Colour.line2.usual : line.usual))
        let (panel, cell) = try (
            window.place(of: "Selection"), window.place(of: "Any, Calm, 2 tracks")
        )
        #expect(try window.colour(panel.midX, panel.minY + 0.25) == edge)
        #expect(try window.colour(cell.midX, cell.minY + 0.25) == edge)

        let empty = try window.place(of: "Cinematic, Driving, 0 tracks")
        let ground = try window.colour(empty.minX + 2, empty.minY + 2)
        let share = increasesContrast ? 0.81 : 0.62
        let dimmed = zip(numbers(Tokens.Colour.text3), ground).map {
            Int(Double($0) * share + Double($1) * (1 - share))
        }
        #expect(zip(try window.brightest(in: empty), dimmed).allSatisfy { abs($0 - $1) <= 3 })
    }

    /// With 8 categories by 5 moods, and one track of each.
    private func openMany(selection: String? = nil) async throws -> Player {
        let kinds = (0..<8).flatMap { category in (0..<5).map { (category, $0) } }
        try folder.addLibrary(
            of: kinds.map { category, mood in
                Self.tone(
                    "\(category) \(mood)", 0, 0, seconds: 1, category: "Category \(category)",
                    mood: "Mood \(mood)")
            })
        try folder.setKinds(
            categories: (0..<8).map { "Category \($0)" }, moods: (0..<5).map { "Mood \($0)" })
        if let selection { try folder.run("UPDATE player SET \(selection)") }
        return await start()
    }

    @Test func eightCategoriesByFiveMoodsHaveTheirPlace() async throws {
        let window = await openWindow(
            for: try await openMany(selection: "category = 'Category 7', mood = 'Mood 4'"))
        await window.press(.tab)
        await window.press(.enter)
        try await focus(is: "Category 7, Mood 4, 1 track", in: window)
        let last = try window.place(of: "Category 7, Mood 4, 1 track")
        #expect(last.height == 40)
        #expect(last.maxX == 375)
        #expect(try window.place(of: "Selection") == CGRect(x: 16, y: 76, width: 368, height: 494))
    }

    @Test func allButItStepsBackInTheTimeOfAChangeOfState() async throws {
        let player = try await open([left, right])
        let clear = await openWindow(for: player, reducesMotion: true)
        let play = CGPoint(x: 200, y: 470)  // in the button, beside its icon
        let atRest = try clear.colour(play.x, play.y)
        let below = CGRect(x: 0, y: 390, width: 400, height: 70)
        #expect(try !clear.ink(in: below).isNull)
        try await clear.click("Everything, 2 tracks")
        let ground = try clear.colour(play.x, 560)
        let dimmed = zip(atRest, ground).map { Double($0) * 0.45 + Double($1) * 0.55 }
        #expect(
            zip(try clear.colour(play.x, play.y), dimmed).allSatisfy { abs(Double($0) - $1) < 2 })
        // As in the frame, of the player only the transport is seen.
        #expect(try clear.ink(in: below).isNull)
        #expect(try clear.ink(in: CGRect(x: 0, y: 545, width: 400, height: 50)).isNull)
    }
}
