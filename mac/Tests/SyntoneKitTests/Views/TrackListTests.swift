import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The list of the tracks that are played, in which one of them is started.
@MainActor @Suite final class TrackListTests: WindowSuite {
    typealias Key = TestWindow.Key

    private let steady = PlayerSuite.tone("steady", 0, 0.5, mood: "Steady")

    /// Short ones, the newest first: `track 0`, `track 1` and so on.
    private func many(_ count: Int) -> [TestTrack] {
        (0..<count).map { Self.tone("track \($0)", 0, 0, seconds: 1) }
    }

    /// All but its button to close it, from the top.
    private func rows(of window: TestWindow) -> [TestWindow.Part] {
        window.controls.filter { $0.name != "Close" }
    }

    private func focus(is name: String, in window: TestWindow) async throws {
        try await until { try window.focused() == name }
    }

    @Test func aClickOnARowPlaysThatTrackAtOnceAndClosesIt() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        #expect(!window.isListOpen)
        try await window.click("Show tracks")
        #expect(window.isListOpen)
        try await window.click("both")
        #expect(!window.isListOpen)
        #expect(player.track?.name == "both")
        #expect(player.isPlaying)
        try await ready(player)
        #expect(isLevel(try record(second), 0.3, 0.3))

        // After it they follow as ever, and before it is the one that it took the place of.
        try await window.click("Next")
        #expect(player.track?.name == "right")
        try await window.click("Previous")
        try await window.click("Previous")
        #expect(player.track?.name == "left")
    }

    @Test func itNamesTheSelectionAndListsItsTracksTheNewestFirstWithAllOfEach() async throws {
        var (liked, heard) = (Self.tone("liked", 0, 0), Self.tone("heard", 0, 0))
        (liked.isLiked, heard.isHeard) = (true, true)
        let long = Self.tone("long", 0, 0, seconds: 65.4)
        let player = try await open([left, long, steady, liked, heard], selection: "mood = 'Calm'")
        player.next()
        let window = await openWindow(for: player)
        try await window.click("Show tracks")

        #expect(try window.part("Tracks · Calm").role == "AXHeading")
        let rows = rows(of: window)
        #expect(rows.map(\.name) == ["left", "long", "liked", "heard"])
        #expect(rows.map(\.value) == ["new, 1:00", "paused, new, 1:05", "1:00, liked", "1:00"])
        #expect(rows.allSatisfy { $0.role == "AXButton" && $0.isEnabled })
        #expect(window.controls.first?.name == "Close")

        await window.press(.space)
        try await until { try window.part("long").value == "plays now, new, 1:05" }
    }

    // MARK: Its keys

    @Test func byKeysAlone() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        await window.press(.tracks)
        #expect(window.isListOpen)
        // Opened without the focus showing, it shows with the first arrow, which goes on from the track
        // that plays.
        #expect(try window.focused() == nil)
        let ways: [(Key, String)] = [
            (.down, "right"), (.down, "both"), (.down, "both"), (.up, "right"), (.up, "left"),
            (.up, "left"), (.down, "right"),
        ]
        for (key, name) in ways {
            await window.press(key)
            try await focus(is: name, in: window)
        }
        #expect(player.track?.name == "left")
        #expect(!player.isPlaying)

        await window.press(.enter)
        #expect(!window.isListOpen)
        #expect(player.track?.name == "right")
        #expect(player.isPlaying)
        try await focus(is: "Show tracks", in: window)

        // Space presses the button, and chooses too where the focus shows.
        await window.press(.space)
        try await focus(is: "right", in: window)
        await window.press(.down)
        await window.press(.space)
        #expect(!window.isListOpen)
        #expect(player.track?.name == "both")
        #expect(player.isPlaying)
    }

    @Test func tabGoesThroughTheRowsAndStaysInIt() async throws {
        let window = await openWindow(for: try await open([left, right, both]))
        await window.press(.tracks)
        for name in ["right", "both", "left", "right"] {
            await window.press(.tab)
            try await focus(is: name, in: window)
        }
        await window.press(.backTab, .shift, times: 2)
        try await focus(is: "both", in: window)
    }

    @Test func tOpensItAndClosesItAndHeldDownItDoesSoOnce() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        await window.press(.tracks, isHeld: true)
        #expect(window.isListOpen)
        await window.press(.tracks, isHeld: true)
        #expect(!window.isListOpen)
        #expect(PlayerKey(event("е", 17)) == .trackList)  // a Cyrillic keyboard
        #expect(PlayerKey(event("t", 17, .command)) == nil)
        #expect(window.beeps == 0)

        // Return that is held down since it has opened the list would choose at once.
        // The focus is on its button since it has closed, and the first Tab shows that.
        await window.press(.tab)
        try await focus(is: "Show tracks", in: window)
        await window.press(.enter, isHeld: true)
        #expect(window.isListOpen)
        #expect(!player.isPlaying)
    }

    private func event(
        _ types: String, _ code: UInt16, _ modifiers: NSEvent.ModifierFlags = []
    ) -> NSEvent {
        NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0,
            windowNumber: 0, context: nil, characters: types, charactersIgnoringModifiers: types,
            isARepeat: false, keyCode: code)!
    }

    @Test func escItsButtonAndAClickBesideItCloseItAndChangeNothing() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        var closed = 0
        (window.window as? PlayerWindow)?.onDone = { closed += 1 }
        let ways: [() async throws -> Void] = [
            { await window.press(.escape, isHeld: true) },
            { try await window.click("Close") },
            { _ = try window.part("Close").press() },
            { await window.click(at: CGPoint(x: 200, y: 400)) },
        ]
        for (i, close) in ways.enumerated() {
            await window.press(.tracks)
            await window.press(.down)
            #expect(window.isListOpen, "\(i)")
            try await close()
            await window.rest()
            #expect(!window.isListOpen, "\(i)")
        }
        #expect(player.track?.name == "left")
        #expect(!player.isPlaying && !player.hasPrevious)
        #expect(closed == 0)
        await window.press(.escape)
        #expect(closed == 1)
        #expect(window.beeps == 0)
    }

    @Test func theOtherKeysAreThePlayersAndTheListShowsWhatTheyDo() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        try await window.click("Show tracks")
        await window.press(.right)
        #expect(player.track?.name == "right")
        #expect(window.isListOpen)
        try await until { try window.part("right").value == "paused, new, 1:00" }
        #expect(try window.part("left").value == "new, 1:00")

        await window.press(.like)
        try await until { try window.part("right").value == "paused, 1:00, liked" }
        await window.press(.space)
        #expect(player.isPlaying)
        try await until { try window.part("right").value == "plays now, 1:00, liked" }
        await window.press(Key.steps[3])
        #expect(player.pulse == .high)
        await window.press(.left)
        #expect(player.track?.name == "left")
        #expect(window.isListOpen)
    }

    @Test func noKeyThatHasAMeaningBeepsWhileItIsOpen() async throws {
        let window = await openWindow(for: try await open([left, right, both]))
        let open = { () async throws in
            if !window.isListOpen { await window.press(.tracks) }
            try #require(window.isListOpen)
        }
        let keys = [
            Key.up, .down, .left, .right, .tab, .backTab, .enter, .space, .like, .tracks, .escape,
        ]
        for key in keys + Key.steps {
            try await open()
            await window.press(key, isHeld: true)
            #expect(window.beeps == 0, "\(key)")
        }
        try await open()
        await window.press(Key(types: "x", code: 7))
        #expect(window.beeps == 1)
    }

    // MARK: With many tracks

    @Test func whenItOpensTheCurrentTrackIsInViewAndHasTheKeyboardsPlace() async throws {
        let player = try await open(many(40))
        for _ in 0..<30 { player.next() }
        #expect(player.track?.name == "track 30")
        let window = await openWindow(for: player)
        await window.press(.tracks)
        let list = try window.place(of: "Tracks")
        #expect(list == CGRect(x: 16, y: 16, width: 368, height: 568))
        // A row far from those in view is not there at all.
        let isInView = { (name: String) in
            try window.has(name) && list.contains(window.place(of: name))
        }
        try await until { try isInView("track 30") }
        for name in ["track 0", "track 39"] { #expect(try !isInView(name), "\(name)") }
        #expect(window.controls.filter(\.isFocused).map(\.name) == ["track 30"])

        // The keys take the list with them, to its ends.
        await window.press(.down)
        try await focus(is: "track 31", in: window)
        await window.press(.down, times: 12)
        try await focus(is: "track 39", in: window)
        #expect(try isInView("track 39"))
        #expect(try !isInView("track 27"))
        await window.press(.up, times: 39)
        try await focus(is: "track 0", in: window)
        #expect(try isInView("track 0"))

        // What is in view can be clicked.
        try await window.click("track 3")
        #expect(player.track?.name == "track 3")
    }

    // MARK: Nothing under it can be pressed

    @Test func aClickBesideItClosesItAndPressesNothing() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let places = [
            CGPoint(x: 288, y: 500),  // Next
            CGPoint(x: 200, y: 564),  // the volume
            CGPoint(x: 46, y: 426),  // Like
            CGPoint(x: 362, y: 332),  // its button
            CGPoint(x: 8, y: 100),  // left of it
            CGPoint(x: 200, y: 8),  // above it
        ]
        for place in places {
            for times in 1...2 {
                await window.press(.tracks)
                #expect(window.isListOpen, "\(place)")
                await window.click(at: place, times: times)
                #expect(!window.isListOpen, "\(place)")
            }
        }
        #expect(player.track?.name == "left")
        #expect(player.track?.isLiked == false)
        #expect(player.volume == 100)
        // The next click there is one like any other.
        await window.click(at: places[0])
        #expect(player.track?.name == "right")
    }

    /// The selection control lies under its heading.
    @Test func aClickOnItWhereNoRowIsDoesNothing() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let control = try window.place(of: "Everything, 2 tracks")
        try await window.click("Show tracks")
        await window.click(at: CGPoint(x: control.midX, y: control.midY))
        await window.click(at: CGPoint(x: 200, y: 111))  // between two rows
        #expect(window.isListOpen)
        #expect(!window.isPickerOpen)
        #expect(player.track?.name == "left" && !player.isPlaying)
    }

    /// Where the row was there is Like then.
    @Test func aDoubleClickOnARowPressesNothingUnderIt() async throws {
        let player = try await open(many(10))
        let window = await openWindow(for: player)
        let like = try window.place(of: "Like")
        let place = CGPoint(x: like.midX, y: like.midY)
        try await window.click("Show tracks")
        let row = try #require(
            try rows(of: window).first { try window.place(of: $0.name).contains(place) })
        await window.click(at: place, times: 2)
        #expect(!window.isListOpen)
        #expect(player.track?.name == row.name)
        #expect(player.track?.isLiked == false)
    }

    /// A row has come to where the button was.
    @Test func aDoubleClickOnItsButtonOnlyOpensIt() async throws {
        let player = try await open(many(10))
        let window = await openWindow(for: player)
        try await window.click("Show tracks", times: 2)
        #expect(window.isListOpen)
        #expect(player.track?.name == "track 0")
        #expect(!player.isPlaying)
    }

    @Test func voiceOverFindsNothingButTheList() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let (next, selection) = (try window.part("Next"), try window.part("Everything, 2 tracks"))
        try await window.click("Show tracks")
        let hidden = [
            "Everything, 2 tracks", "Show tracks", "Pulse off", "Like", "Not for me", "Previous",
            "Next", "Volume",
        ]
        for name in hidden + ["Play", "Session clock 0:00:00, paused"] {
            #expect(!window.has(name), "\(name)")
        }
        #expect(window.parts.count { $0.name == "left" } == 1)
        // VoiceOver may still be there.
        _ = next.press()
        _ = selection.press()
        await window.rest()
        #expect(player.track?.name == "left")
        #expect(!window.isPickerOpen)

        #expect(try window.part("right").press())
        await window.rest()
        #expect(!window.isListOpen)
        #expect(player.track?.name == "right")
        for name in hidden + ["Pause"] { #expect(window.has(name), "\(name)") }
    }

    @Test func voiceOverGoesWithTheKeyboard() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let focused = { window.controls.filter(\.isFocused).map(\.name) }
        await window.press(.tab, times: 2)
        #expect(focused() == ["Show tracks"])
        await window.press(.enter)
        try await until { focused() == ["left"] }
        await window.press(.down)
        try await until { focused() == ["right"] }
        await window.press(.escape)
        try await until { focused() == ["Show tracks"] }
    }

    // MARK: The list and the picker

    @Test func theListAndThePickerAreNeverOpenAtOnce() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try await window.click("Everything, 2 tracks")
        #expect(window.isPickerOpen)
        await window.press(.tracks)
        #expect(window.isListOpen)
        #expect(!window.isPickerOpen)
        // The focus is in the list, and not on the control of the picker that has gone.
        try await until { window.controls.filter(\.isFocused).map(\.name) == ["left"] }
        await window.press(.down)
        try await focus(is: "right", in: window)
        await window.press(.escape)
        #expect(!window.isListOpen && !window.isPickerOpen)
        try await focus(is: "Show tracks", in: window)

        // With the focus in the picker too.
        await window.press(.backTab, .shift)
        await window.press(.enter)
        try await until { window.isPickerOpen }
        await window.press(.tracks)
        #expect(window.isListOpen && !window.isPickerOpen)
        try await focus(is: "left", in: window)
        await window.press(.down)
        await window.press(.enter)
        #expect(!window.isListOpen && !window.isPickerOpen)
        #expect(player.track?.name == "right")
        #expect(player.selection == .everything)
    }

    @Test func itCallsOffTheQuestionWhetherToRemoveTheTrack() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try await window.click("Not for me")
        #expect(window.has("Remove?"))
        await window.press(.tracks)
        #expect(window.isListOpen)
        await window.press(.escape)
        #expect(!window.isListOpen)
        #expect(window.has("Not for me"))
        #expect(names(player) == ["left", "right"])
    }

    @Test func closedWithTheWindowItIsClosedWhenThatOpensAgain() async throws {
        let window = await openWindow(for: try await open([left, right]))
        await window.press(.tracks)
        window.window.close()
        window.window.orderFrontRegardless()
        await window.rest()
        #expect(!window.isListOpen)
        #expect(window.has("Show tracks"))
    }

    // MARK: What is chosen

    @Test func theTrackThatPlaysGoesOnWhereItWasWhenItIsChosen() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(3 * second)
        player.pause()
        _ = try record(soft)
        let window = await openWindow(for: player)
        try await window.click("Show tracks")
        try await window.click("left")
        #expect(!window.isListOpen)
        #expect(player.isPlaying)
        #expect(player.track?.name == "left" && !player.hasPrevious)
        _ = try record(second)
        #expect(player.place > 3.5)
    }

    @Test func aTrackThatCannotBePlayedGivesWayToTheOneThatWasNext() async throws {
        let player = try await open([left, right, both])
        try FileManager.default.removeItem(at: folder.audio(of: both))
        let window = await openWindow(for: player)
        try await window.click("Show tracks")
        try await window.click("both")
        #expect(!window.isListOpen)
        try await until { window.has("right") }
        #expect(player.isPlaying && !player.isBroken)
        try await ready(player)
    }

    // MARK: The library may change meanwhile

    @Test func aTrackThatTheOtherAppDeletesGoesAndTheKeyboardIsAtTheOneInItsRow() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        await window.press(.tracks)
        await window.press(.down)
        try await focus(is: "right", in: window)
        try folder.delete(right)
        try await look(player)
        try await until { !window.has("right") }
        try await focus(is: "both", in: window)
        await window.press(.enter)
        #expect(player.track?.name == "both")

        // The last one leaves the one before it.
        await window.press(.tracks)
        try await focus(is: "both", in: window)
        try folder.delete(both)
        try await look(player)
        try await focus(is: "left", in: window)
        #expect(window.isListOpen)
    }

    @Test func aTrackThatGetsAnotherNameShowsItAndOneThatIsNewComesFirst() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        await window.press(.tracks)
        await window.press(.down)
        try folder.run(
            "UPDATE verdicts SET own_name = 'Rain', liked = 1 WHERE track = '\(right.id)'")
        try folder.add(Self.tone("new", 0, 0, seconds: 1))
        try await look(player)
        try await until { window.has("Rain") }
        #expect(rows(of: window).map(\.name) == ["new", "left", "Rain"])
        #expect(try window.part("Rain").value == "1:00, liked")
        try await focus(is: "Rain", in: window)
        await window.press(.enter)
        #expect(player.track?.name == "Rain")
    }

    @Test func whenTheLastTrackOfTheSelectionGoesItCloses() async throws {
        let player = try await open([left, steady], selection: "mood = 'Steady'")
        let window = await openWindow(for: player)
        try await window.click("Show tracks")
        #expect(rows(of: window).map(\.name) == ["steady"])
        try folder.delete(steady)
        try await look(player)
        try await until { !window.isListOpen }
        try folder.add(steady)
        try await look(player)
        try await until { player.library.tracks.count == 2 }
        await window.rest()
        #expect(!window.isListOpen)
    }

    // MARK: Without a track to list

    @Test func whereNothingMatchesAndInAnEmptyLibraryThereIsNoneAndTDoesNothing() async throws {
        for (tracks, selection) in [([left], "mood = 'Steady'"), ([], "mood = NULL")] {
            let player = try await open(tracks, selection: selection)
            let window = await openWindow(for: player)
            #expect(!window.has("Show tracks"))
            await window.press(.tracks, isHeld: true)
            #expect(!window.isListOpen)
            #expect(window.beeps == 0)
            window.close()
            try folder.removeLibrary()
        }
    }

    /// The track of the selection before plays to its end.
    @Test func whileATrackPlaysThatIsTheLastOfItsSelectionItsButtonIsDimmed() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        player.choose(.tracks(mood: "Steady"))
        let window = await openWindow(for: player)
        #expect(window.has("left"))
        #expect(try !window.part("Show tracks").isEnabled)
        try await window.click("Show tracks")
        await window.press(.tracks)
        #expect(!window.isListOpen)
        #expect(window.beeps == 0)
    }

    /// The picker, opened by T's neighbour or by a click, stays as it is.
    @Test func withoutATrackToListTLeavesThePickerOpen() async throws {
        let player = try await open([left], selection: "mood = 'Steady'")
        let window = await openWindow(for: player)
        try await window.click("Steady, 0 tracks")
        #expect(window.isPickerOpen)
        await window.press(.tracks)
        #expect(window.isPickerOpen && !window.isListOpen)
    }

    // MARK: Its looks

    @Test func eachPartStandsInItsPlace() async throws {
        let window = await openWindow(for: try await open([left, right]))
        #expect(
            try window.place(of: "Show tracks") == CGRect(x: 348, y: 318, width: 28, height: 28))
        try await window.click("Show tracks")
        let places = [
            ("Tracks", CGRect(x: 16, y: 16, width: 368, height: 146)),
            ("Close", CGRect(x: 348, y: 24, width: 28, height: 28)),
            ("left", CGRect(x: 24, y: 69, width: 352, height: 40)),
            ("right", CGRect(x: 24, y: 113, width: 352, height: 40)),
        ]
        for (name, expected) in places {
            #expect(try window.place(of: name) == expected, "\(name)")
        }
        #expect(try window.place(of: "Tracks · Everything").minX == 32)
    }

    /// Its name is cut, and its length and its heart stand where those of the others do.
    @Test func aLongNameLeavesTheRestOfItsRowInItsPlace() async throws {
        var long = Self.tone(Long.name, 0, 0, category: Long.category, mood: Long.mood)
        long.isLiked = true
        let window = await openWindow(
            for: try await open(
                [left, long], selection: "category = '\(Long.category)', mood = '\(Long.mood)'"),
            reducesMotion: true)
        try await window.click("Show tracks")
        #expect(try window.place(of: Long.name) == CGRect(x: 24, y: 69, width: 352, height: 40))
        let heading = try window.place(of: "Tracks · \(Long.category) · \(Long.mood)")
        #expect(heading.minX == 32 && heading.maxX <= 340)
        // The heart, in the accent, under the middle of the button that closes it.
        let heart = CGRect(x: 354, y: 69, width: 16, height: 40)
        #expect(try window.brightest(in: heart) == numbers(Tokens.Colour.accent))
        #expect(try window.place(of: "Tracks").height == 102)
    }

    /// The names stand under each other, and so do the lengths, with a mark and a heart or without.
    @Test func theTrackThatPlaysIsInTheAccentAndHasItsMark() async throws {
        var liked = right
        liked.isLiked = true
        let window = await openWindow(for: try await open([left, liked]), reducesMotion: true)
        try await window.click("Show tracks")
        let (first, second) = (try window.place(of: "left"), try window.place(of: "right"))
        let part = { (row: CGRect, from: Double, to: Double) in
            CGRect(x: from, y: row.minY + 4, width: to - from, height: row.height - 8)
        }
        let (mark, name, length, heart) = (
            (32.0, 48.0), (56.0, 120.0), (300.0, 346.0), (354.0, 370.0)
        )
        #expect(
            try window.brightest(in: part(first, mark.0, mark.1)) == numbers(Tokens.Colour.accent))
        #expect(
            try window.brightest(in: part(first, name.0, name.1)) == numbers(Tokens.Colour.accent))
        #expect(try window.ink(in: part(first, heart.0, heart.1)).isNull)
        #expect(try window.ink(in: part(second, mark.0, mark.1)).isNull)
        #expect(
            try window.brightest(in: part(second, name.0, name.1)) == numbers(Tokens.Colour.text1))
        #expect(
            try window.brightest(in: part(second, heart.0, heart.1))
                == numbers(Tokens.Colour.accent))
        let names = try [first, second].map { try window.ink(in: part($0, 24, 200)).minX }
        #expect(abs(names[1] - 56) < 2)
        let lengths = try [first, second].map {
            try window.ink(in: part($0, length.0, length.1)).maxX
        }
        #expect(lengths[0] == lengths[1] && lengths[0] <= 346)
    }

    @Test func allButItStepsBack() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player, reducesMotion: true)
        let play = CGPoint(x: 200, y: 470)  // in the button, beside its icon
        let atRest = try window.colour(play.x, play.y)
        try await window.click("Show tracks")
        let ground = try window.colour(play.x, 560)
        let dimmed = zip(atRest, ground).map { Double($0) * 0.45 + Double($1) * 0.55 }
        #expect(
            zip(try window.colour(play.x, play.y), dimmed).allSatisfy { abs(Double($0) - $1) < 2 })
        // Of the player only the transport is seen, as under the picker.
        #expect(try window.ink(in: CGRect(x: 0, y: 170, width: 400, height: 290)).isNull)
        #expect(try window.ink(in: CGRect(x: 0, y: 545, width: 400, height: 50)).isNull)

        // And with so many tracks that the list would reach it, not that either.
        try folder.removeLibrary()
        let full = await openWindow(for: try await open(many(9)), reducesMotion: true)
        try await full.click("Show tracks")
        #expect(try full.place(of: "Tracks").maxY == 470)
        #expect(try full.ink(in: CGRect(x: 0, y: 471, width: 400, height: 124)).isNull)
    }
}
