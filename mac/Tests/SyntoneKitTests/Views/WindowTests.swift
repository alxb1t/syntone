import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// What the window shows. `make mac-pictures` draws it.
@MainActor @Suite final class WindowTests: WindowSuite {
    private let clock = CGRect(x: 0, y: 135, width: 400, height: 96)

    @Test func itIsAPanelOf400By600ThatIsAlwaysDark() async throws {
        let window = await openWindow(for: try await open([left])).window
        #expect(window.frame.size == CGSize(width: 400, height: 600))
        #expect(window.contentView?.frame.size == CGSize(width: 400, height: 600))
        #expect(!window.styleMask.contains(.resizable) && !window.isMovable)
        #expect(window.title == "Syntone")
        #expect(window.effectiveAppearance.name == .darkAqua)
    }

    /// The app in front stays in front, and is not hidden by one that is not there.
    @Test func itTakesTheKeysAndNotTheFront() async throws {
        let window = await openWindow(for: try await open([left])).window
        #expect(window.styleMask.contains(.nonactivatingPanel))
        #expect(window.canBecomeKey && !window.canBecomeMain)
        #expect((window as? NSPanel)?.hidesOnDeactivate == false)
    }

    @Test func outsideItsRoundCornersThereIsNothing() async throws {
        let window = await openWindow(for: try await open([left])).window
        #expect(!window.isOpaque && window.backgroundColor == .clear)
        #expect(window.contentView?.layer?.cornerRadius == 20)
        #expect(window.contentView?.layer?.masksToBounds == true)
    }

    @Test func itOpensPausedWithWhatWasPlayedLast() async throws {
        let calm = Self.tone("calm", 0.5, 0, category: "Cinematic", mood: "Calm")
        let selection = "category = 'Cinematic', mood = 'Calm'"
        let window = await openWindow(
            for: try await open([left, calm], selection: selection, pulse: .low))
        #expect(window.has("Cinematic · Calm, 1 track"))
        #expect(window.has("calm"))
        #expect(window.has("Play"))
        #expect(window.has("Session clock 0:00:00, paused"))
        #expect(try window.part("Pulse").value == "Low")
        #expect(recorder.loudspeakers.connected.isEmpty)
    }

    @Test func eachControlStandsInItsPlaceAndHasItsSize() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let places = [
            ("Everything, 2 tracks", CGRect(x: 24, y: 24, width: 352, height: 44)),
            ("left", CGRect(x: 24, y: 319, width: 0, height: 26)),
            ("Show tracks", CGRect(x: 348, y: 318, width: 28, height: 28)),
            ("Like", CGRect(x: 24, y: 404, width: 44, height: 44)),
            ("Not for me", CGRect(x: 332, y: 404, width: 44, height: 44)),
            ("Previous", CGRect(x: 88, y: 476, width: 48, height: 48)),
            ("Play", CGRect(x: 164, y: 464, width: 72, height: 72)),
            ("Next", CGRect(x: 264, y: 476, width: 48, height: 48)),
            ("Quit Syntone", CGRect(x: 348, y: 550, width: 28, height: 28)),
        ]
        for (name, expected) in places {
            var place = try window.place(of: name)
            if expected.width == 0 { place.size.width = 0 }  // as wide as its text
            #expect(place == expected, "\(name)")
        }
        let slider = try window.slider()
        #expect(slider == CGRect(x: 52, y: 556, width: 280, height: 16))
    }

    @Test func eachControlHasANameAndSaysHowItIs() async throws {
        let player = try await open([left, right], pulse: .medium)
        let window = await openWindow(for: player)
        let controls = window.parts.filter {
            ["AXButton", "AXCheckBox", "AXSlider"].contains($0.role)
        }
        #expect(
            controls.map { "\($0.role) \($0.name)" } == [
                "AXButton Everything, 2 tracks", "AXButton Show tracks", "AXButton Pulse",
                "AXCheckBox Like", "AXButton Not for me", "AXButton Previous", "AXButton Play",
                "AXButton Next", "AXSlider Volume", "AXButton Quit Syntone",
            ])
        #expect(try window.part("Like").value == "0")
        #expect(try !window.part("Previous").isEnabled)

        try await window.click("Like")
        try await window.click("Next")
        try await window.click("Previous")
        try await window.click("Next")
        try await window.click("Play")
        try await until { window.has("Pause") }
        #expect(player.isPlaying)
        #expect(window.has("right"))
        #expect(try window.part("Previous").isEnabled)
        try await window.click("Previous")
        try await until { window.has("left") }
        #expect(try window.part("Like").value == "1")
    }

    /// What only repeats a name, or is drawn beside one, is not among them.
    @Test func voiceOverReadsAllThatIsSeenAndNothingTwice() async throws {
        let window = await openWindow(
            for: try await open([left, right], pulse: .medium))
        let read = window.parts.map { "\($0.role) \($0.name.isEmpty ? $0.value : $0.name)" }
        #expect(
            read == [
                "AXGroup ", "AXButton Everything, 2 tracks",
                "AXStaticText Session clock 0:00:00, paused", "AXHeading left",
                "AXButton Show tracks", "AXStaticText Electronic", "AXStaticText Calm",
                "AXButton Pulse", "AXCheckBox Like", "AXButton Not for me",
                "AXButton Previous", "AXButton Play", "AXButton Next", "AXSlider Volume",
                "AXValueIndicator 100", "AXButton Quit Syntone",
            ])
    }

    // MARK: The pulse: its chip says how strong it is, and sets it. `docs/design/spec.md`, section 5.1

    /// VoiceOver may stand elsewhere, and is told.
    @Test func theStrengthOfThePulseIsReadBesideTheMoodAndAKeyThatChangesItIsSaid() async throws {
        let player = try await open([left], pulse: .low)
        let window = await openWindow(for: player)
        #expect(try window.part("Pulse").value == "Low")
        #expect(try window.brightest(in: window.place(of: "Pulse")) == numbers(Tokens.Colour.text2))
        await window.press(TestWindow.Key.steps[3])
        try await until { try window.part("Pulse").value == "High" }
        #expect(player.pulse == .high)
        #expect(window.said == ["Pulse high"])
    }

    /// As every chip looks, and the keys have their own way to it: Tab passes it over.
    @Test func aClickOnTheChipOfThePulseTakesTheNextStrengthAndAfterHighComesOff() async throws {
        let player = try await open([left], pulse: .medium)
        let window = await openWindow(for: player)
        let (chip, mood) = try (window.place(of: "Pulse"), window.place(of: "Calm"))
        #expect(chip.height == 24 && chip.midY == mood.midY)
        // Its glass and its edge are those of the chip beside it, whose text alone has a place. What shines
        // through them differs by a hair.
        for (own, beside) in [
            (CGPoint(x: chip.minX + 5, y: chip.midY), CGPoint(x: mood.minX - 5, y: chip.midY)),
            (
                CGPoint(x: chip.midX, y: chip.minY + 0.25),
                CGPoint(x: mood.midX, y: chip.minY + 0.25)
            ),
        ] {
            let colours = try (window.colour(own.x, own.y), window.colour(beside.x, beside.y))
            #expect(zip(colours.0, colours.1).allSatisfy { abs($0 - $1) <= 3 }, "\(colours)")
        }

        try await window.click("Pulse")
        #expect(player.pulse == .high)
        #expect(try window.part("Pulse").value == "High")
        try await window.click("Pulse")
        #expect(player.pulse == .off)
        try await saved(player)
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "Off")
        // The mouse was there, and nothing was read to it twice.
        #expect(window.said.isEmpty)
    }

    @Test func voiceOverSetsThePulseFromTheChipThatNamesIt() async throws {
        let player = try await open([left], pulse: .low)
        let window = await openWindow(for: player)
        let chip = { try window.part("Pulse") }
        #expect(try chip().role == "AXButton")
        #expect(try chip().help.contains("For all Calm tracks"))

        for strength in [PulseStrength.medium, .high, .high] {
            #expect(try chip().increment())
            await window.rest()
            #expect(player.pulse == strength)
            #expect(try chip().value == strength.rawValue)
        }
        for strength in [PulseStrength.medium, .low, .off, .off] {
            #expect(try chip().decrement())
            await window.rest()
            #expect(player.pulse == strength)
        }
        #expect(try chip().press())
        await window.rest()
        #expect(player.pulse == .low)
        try await saved(player)
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "Low")
    }

    /// Nothing can be set where nothing is to be done with first.
    @Test func underThePickerTheChipOfThePulseDoesNothing() async throws {
        let player = try await open([left], pulse: .low)
        let window = await openWindow(for: player)
        let chip = try window.part("Pulse")
        try await window.click("Everything, 1 track")
        _ = chip.press()  // VoiceOver may still be there
        _ = chip.increment()
        await window.rest()
        #expect(player.pulse == .low)
    }

    @Test func untilTheLibraryIsReadItCanOnlyBeQuit() async throws {
        try folder.addLibrary(of: [left])
        let player = player()
        let window = await openWindow(for: player)
        #expect(window.parts.compactMap { $0.name.isEmpty ? nil : $0.name } == ["Quit Syntone"])

        await player.load()
        try await until { window.has("left") }
    }

    @Test func pausedTheClockIsDimmed() async throws {
        let player = try await open([left, right], played: .seconds(5047))
        let window = await openWindow(for: player)
        #expect(try window.brightest(in: clock) == numbers(Tokens.Colour.text2))
        #expect(window.has("Session clock 1:24:07, paused"))

        player.play()
        try await until { try window.brightest(in: clock) == numbers(Tokens.Colour.text1) }
        #expect(window.has("Session clock 1:24:07, this sitting"))
    }

    @Test func withReduceMotionTheClockIsDimmedAtOnce() async throws {
        let player = try await open([left, right], played: .seconds(5047))
        player.play()
        let window = await openWindow(for: player, reducesMotion: true)
        #expect(try window.brightest(in: clock) == numbers(Tokens.Colour.text1))
        player.pause()
        await window.rest()
        #expect(try window.brightest(in: clock) == numbers(Tokens.Colour.text2))
        #expect(Fade.ofState(cuts: true) == nil)
        #expect(Fade.ofState(cuts: false) == .easeInOut(duration: 1.2))
    }

    /// Its digits are 76/88 as high then, and it does not leave the padding of the window.
    @Test(arguments: [(35_999, 1.0), (36_000, 76.0 / 88), (359_999, 76.0 / 88)])
    func theClockHasItsPlaceAtAnyHour(seconds: Int, size: Double) async throws {
        let short = await openWindow(for: try await open([left], played: .seconds(0)))
        let height = try short.ink(in: clock).height
        short.close()
        let player = await start(played: .seconds(seconds))
        let ink = try await openWindow(for: player).ink(in: clock)
        #expect(abs(ink.height - height * size) <= 1)
        #expect(ink.minX >= 24 && ink.maxX <= 376)
        #expect(abs(ink.midX - 200) < 8)
    }

    @Test func aLongNameGrowsUpwardsAndMovesNothing() async throws {
        let long = Self.tone(
            "\(Long.name) and all the way back", 0.5, 0, category: Long.category, mood: Long.mood)
        let window = await openWindow(for: try await open([long]))
        let place = try window.place(of: long.name)
        #expect(abs(place.maxY - 345) < 0.5)
        #expect(abs(place.height - (26 + 2 * 28)) < 0.5)
        #expect(place.minX == 24 && place.maxX <= 376)
        #expect(try window.place(of: "Like").minY == 404)
        // The clock stands where it did, and there is nothing beside the padding.
        #expect(abs(try window.ink(in: clock).maxY - 216) <= 1)
        let beside = CGRect(x: 377, y: 60, width: 22, height: 480)
        #expect(try window.ink(in: beside).isNull)
    }

    // MARK: The states of a control: `docs/design/spec.md`, section 4

    @Test func underTheMouseAControlIsBrighterAndPressedItIsSmaller() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let corner = (x: 340.0, y: 55.0)  // in the selection control
        #expect(try window.colour(corner.x, corner.y) != numbers(Tokens.Colour.bg3))
        try await window.move(to: "Everything, 2 tracks")
        try await until { try window.colour(corner.x, corner.y) == numbers(Tokens.Colour.bg3) }

        let play = CGRect(x: 150, y: 499, width: 100, height: 2)
        let atRest = try window.edges(in: play)
        window.send(.leftMouseDown, at: CGPoint(x: 200, y: 500))
        try await until { try window.edges(in: play) < atRest }
        #expect(abs(try window.edges(in: play) - atRest * 0.96) <= 1)
        window.send(.leftMouseUp, at: CGPoint(x: 200, y: 500))
        try await until { try window.edges(in: play) == atRest }
    }

    /// The hand of a test on the mouse: `TestWindow.move`. The real mouse may be moved at any time by
    /// whoever sits at this Mac, so it is put as far from the edges of the window as it can be. Here the
    /// mouse is one of the test, which stays where it is.
    @Test func forAHoverTheMiddleOfTheWindowGoesToTheMouse() async throws {
        let window = await openWindow(for: try await open([left, right]))
        window.mouse = { CGPoint(x: 700, y: 500) }
        try await window.move(to: "Next")
        let frame = window.window.frame
        #expect(CGPoint(x: frame.midX, y: frame.midY) == CGPoint(x: 700, y: 500))
    }

    /// Here the mouse is one of the test, which is elsewhere after the view has come.
    @Test func aMouseThatHasLeftTheWindowMeanwhileIsFollowed() async throws {
        let window = await openWindow(for: try await open([left, right]))
        var places = [CGPoint(x: 300, y: 300), CGPoint(x: 1200, y: 400)]
        var asked = 0
        window.mouse = {
            asked += 1
            return places.count > 1 ? places.removeFirst() : places[0]
        }
        try await window.move(to: "Next")
        #expect(window.window.frame.contains(CGPoint(x: 1200, y: 400)))
        // As the window went there, and once its view had come: two times two.
        #expect(asked == 4)
    }

    /// With Increase Contrast it loses half as much.
    @Test(arguments: [(false, 0.4), (true, 0.7)])
    func whatCannotBePressedIsDimmed(increasesContrast: Bool, left share: Double) async throws {
        let window = await openWindow(
            for: try await open([left, right]), increasesContrast: increasesContrast)
        let (previous, next) = try (
            window.brightest(in: window.place(of: "Previous")),
            window.brightest(in: window.place(of: "Next"))
        )
        #expect(next == numbers(Tokens.Colour.text1))
        // Beside its icon, for the button has no colour of its own.
        let place = try window.place(of: "Previous")
        let ground = try window.colour(place.midX, place.midY - 12)
        let dimmed = zip(next, ground).map { Int(Double($0) * share + Double($1) * (1 - share)) }
        // A ring of the background may lie under it.
        #expect(zip(previous, dimmed).allSatisfy { abs($0 - $1) <= 5 })
    }

    @Test func whatIsOnIsInTheAccentAndPlayNeverIs() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let place = try window.place(of: "Like").insetBy(dx: 12, dy: 12)
        #expect(try window.brightest(in: place) == numbers(Tokens.Colour.text2))
        try await window.click("Like")
        try await window.click("Play")
        try await until { window.has("Pause") }
        #expect(try window.brightest(in: place) == numbers(Tokens.Colour.accent))
        let play = try window.place(of: "Pause").insetBy(dx: 12, dy: 12)
        #expect(try window.brightest(in: play) == numbers(Tokens.Colour.text1))
    }

    // MARK: Increase Contrast: `docs/design/spec.md`, section 3

    /// The edge of the window, a chip, a round control, the play button and the bar of the volume. No setting
    /// of this Mac is changed: the window is told.
    @Test(arguments: [false, true])
    func withIncreaseContrastEdgesAreStrongAndGlassIsSolid(increasesContrast: Bool) async throws {
        folder.defaults.set(50.0, forKey: "volume")
        let window = await openWindow(
            for: try await open([left, right]), increasesContrast: increasesContrast)
        let chip = try window.place(of: "Electronic")
        let (like, play) = try (window.place(of: "Like"), window.place(of: "Play"))
        let bar = try window.slider()
        let edges = [
            try window.colour(200, 0.25), try window.colour(chip.midX, chip.midY - 11.75),
            try window.colour(like.midX, like.minY + 0.25),
            try window.colour(play.midX, play.minY + 0.25),
            try window.colour(bar.maxX - 40, bar.midY - 1.75),
        ]
        let fills = [
            try window.colour(chip.minX - 6, chip.midY),
            try window.colour(like.minX + 8, like.midY),
        ]
        // A round one has its edge in a part of that pixel only.
        let isStrong = { (edge: [Int]) in
            zip(edge, numbers(Tokens.Colour.text3)).allSatisfy { abs($0 - $1) <= 3 }
        }
        if increasesContrast {
            #expect(edges.allSatisfy(isStrong), "\(edges)")
            #expect(fills == Array(repeating: numbers(Tokens.Colour.bg0), count: 2))
        } else {
            #expect(!edges.contains(where: isStrong), "\(edges)")
            #expect(edges[4] == numbers(Tokens.Colour.line2.usual))
            #expect(fills.allSatisfy { $0 != numbers(Tokens.Colour.bg0) })
        }
    }

    // MARK: The name goes with the sound

    @Test func theNextNameIsThereAtOnceAndTheOneBeforeLeaves() async throws {
        let window = await openWindow(for: try await open([left, right]))
        try await window.click("Next")
        #expect(window.has("right"))
        #expect(!window.has("left"))
        // Then nothing is left of it.
        let place = CGRect(x: 24, y: 310, width: 352, height: 72)
        let only = await openWindow(for: try await openAgain(from: "right"))
        try await until { try window.ink(in: place) == only.ink(in: place) }
    }

    private func openAgain(from name: String) async throws -> Player {
        let player = await start()
        while player.track?.name != name { player.next() }
        return player
    }

    @Test func namesFadeAsLongAsTheSoundAndNeverMoreThanTwo() {
        let tracks = ["a", "b", "c"].map {
            Track(
                id: $0, name: $0, category: "", mood: "", isLiked: false, length: 1, loudness: nil)
        }
        var names = Names()
        names.show(tracks[0], fade: 1)
        #expect(names.shown.map(\.comes) == [nil])  // the first is simply there

        names.show(tracks[1], fade: 4)
        #expect(names.shown.map(\.track.name) == ["a", "b"])
        #expect(names.shown.map(\.leaves) == [4, nil])
        #expect(names.shown.map(\.comes) == [nil, 4])

        names.show(tracks[2], fade: 1)
        #expect(names.shown.map(\.track.name) == ["b", "c"])
        #expect(names.shown.map(\.leaves) == [1, nil])
        #expect(names.shown.map(\.comes) == [4, 1])  // its way in goes on

        var liked = tracks[2]
        liked.isLiked = true
        names.show(liked, fade: 1)
        #expect(names.shown.map(\.track.isLiked) == [false, true])
        names.letGo()
        #expect(names.shown.map(\.track.name) == ["c"])

        names.show(tracks[0], fade: nil)
        #expect(names.shown.map(\.track.name) == ["a"])
        #expect(names.shown.map(\.comes) == [nil])
    }
}
