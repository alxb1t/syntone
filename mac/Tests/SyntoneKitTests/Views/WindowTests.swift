import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// What the window shows. `make mac-pictures` draws it beside the frames.
@MainActor @Suite final class WindowTests: WindowSuite {
    private let clock = CGRect(x: 0, y: 170, width: 400, height: 96)

    @Test func itIsOneWindowOf400By700ThatIsAlwaysDark() async throws {
        let window = await openWindow(for: try await open([left])).window
        #expect(window.frame.size == CGSize(width: 400, height: 700))
        #expect(window.contentView?.frame.size == CGSize(width: 400, height: 700))
        #expect(!window.styleMask.contains(.resizable))
        #expect(window.title == "syntone")
        #expect(window.effectiveAppearance.name == .darkAqua)
        for button in [NSWindow.ButtonType.closeButton, .miniaturizeButton] {
            #expect(window.standardWindowButton(button)?.isEnabled == true)
        }
    }

    @Test func itsNameStandsOnTheLineOfTheButtonsOfTheWindow() async throws {
        let window = await openWindow(for: try await open([left]))
        let button = try #require(window.window.standardWindowButton(.closeButton))
        let place = button.convert(button.bounds, to: nil)
        #expect(try window.place(of: "syntone").midY == window.window.frame.height - place.midY)
        #expect(try window.place(of: "syntone").midX == 200)
    }

    @Test func itOpensPausedWithWhatWasPlayedLast() async throws {
        let calm = Self.tone("calm", 0.5, 0, category: "Cinematic", mood: "Calm")
        let selection = "category = 'Cinematic', mood = 'Calm', pulse = 'Low'"
        let window = await openWindow(for: try await open([left, calm], selection: selection))
        #expect(window.has("Cinematic · Calm, 1 track"))
        #expect(window.has("calm"))
        #expect(window.has("Play"))
        #expect(window.has("Session clock 0:00:00, paused"))
        #expect(try window.part("Low").value == "1")
        #expect(recorder.loudspeakers.connected.isEmpty)
    }

    /// The numbers are those of frame 01.
    @Test func eachControlStandsInItsPlaceAndHasItsSize() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let places = [
            ("Everything, 2 tracks", CGRect(x: 24, y: 44, width: 352, height: 44)),
            ("left", CGRect(x: 24, y: 369, width: 0, height: 26)),
            ("Pulse", CGRect(x: 24, y: 448, width: 352, height: 32)),  // with its word
            ("Off", CGRect(x: 79, y: 451, width: 72, height: 26)),
            ("High", CGRect(x: 301, y: 451, width: 72, height: 26)),
            ("Like", CGRect(x: 24, y: 504, width: 44, height: 44)),
            ("Not for me", CGRect(x: 332, y: 504, width: 44, height: 44)),
            ("Previous", CGRect(x: 88, y: 576, width: 48, height: 48)),
            ("Play", CGRect(x: 164, y: 564, width: 72, height: 72)),
            ("Next", CGRect(x: 264, y: 576, width: 48, height: 48)),
        ]
        for (name, expected) in places {
            var place = try window.place(of: name)
            if expected.width == 0 { place.size.width = 0 }  // as wide as its text
            #expect(place == expected, "\(name)")
        }
        let slider = try window.slider()
        #expect(slider == CGRect(x: 52, y: 656, width: 324, height: 16))
    }

    @Test func eachControlHasANameAndSaysHowItIs() async throws {
        let player = try await open([left, right], selection: "pulse = 'Medium'")
        let window = await openWindow(for: player)
        let controls = window.parts.filter {
            ["AXButton", "AXCheckBox", "AXSlider"].contains($0.role)
        }
        #expect(
            controls.map { "\($0.role) \($0.name)" } == [
                "AXButton Everything, 2 tracks", "AXCheckBox Off", "AXCheckBox Low",
                "AXCheckBox Medium", "AXCheckBox High", "AXCheckBox Like", "AXButton Not for me",
                "AXButton Previous", "AXButton Play", "AXButton Next", "AXSlider Volume",
            ])
        #expect(["Off", "Medium", "Like"].map { try? window.part($0).value } == ["0", "1", "0"])
        #expect(try !window.part("Previous").isEnabled)

        try await window.click("Like")
        try await window.click("High")
        try await window.click("Next")
        try await window.click("Previous")
        try await window.click("Next")
        try await window.click("Play")
        try await until { window.has("Pause") }
        #expect(player.isPlaying)
        #expect(player.pulse == .high)
        #expect(try window.part("High").value == "1")
        #expect(try window.part("Medium").value == "0")
        #expect(window.has("right"))
        #expect(try window.part("Previous").isEnabled)
        try await window.click("Previous")
        try await until { window.has("left") }
        #expect(try window.part("Like").value == "1")
    }

    /// What only repeats a name, or is drawn beside one, is not among them.
    @Test func voiceOverReadsAllThatIsSeenAndNothingTwice() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let read = window.parts.map { "\($0.role) \($0.name.isEmpty ? $0.value : $0.name)" }
        #expect(
            read == [
                "AXGroup ", "AXHeading syntone", "AXButton Everything, 2 tracks",
                "AXStaticText Session clock 0:00:00, paused", "AXHeading left",
                "AXStaticText Electronic", "AXStaticText Calm", "AXGroup Pulse", "AXCheckBox Off",
                "AXCheckBox Low", "AXCheckBox Medium", "AXCheckBox High", "AXCheckBox Like",
                "AXButton Not for me", "AXButton Previous", "AXButton Play", "AXButton Next",
                "AXSlider Volume", "AXValueIndicator 100",
            ])
    }

    @Test func untilTheLibraryIsReadThereIsOnlyTheNameOfTheApp() async throws {
        try folder.addLibrary(of: [left])
        let player = player()
        let window = await openWindow(for: player)
        #expect(window.parts.compactMap { $0.name.isEmpty ? nil : $0.name } == ["syntone"])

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
        let name =
            "The long way home through the harbour, past the lanterns, with rain on every roof"
        let long = Self.tone(
            "\(name) and all the way back", 0.5, 0, category: "Contemporary orchestral music",
            mood: "Contemplative and slow")
        let window = await openWindow(for: try await open([long]))
        let place = try window.place(of: long.name)
        #expect(abs(place.maxY - 395) < 0.5)
        #expect(abs(place.height - (26 + 2 * 28)) < 0.5)
        #expect(place.minX == 24 && place.maxX <= 376)
        #expect(try window.place(of: "Like").minY == 504)
        // The clock stands where it did, and there is nothing beside the padding.
        #expect(abs(try window.ink(in: clock).maxY - 251) <= 1)
        let beside = CGRect(x: 377, y: 60, width: 23, height: 580)
        #expect(try window.ink(in: beside).isNull)
    }

    // MARK: The states of a control: `docs/design/spec.md`, section 4

    @Test func underTheMouseAControlIsBrighterAndPressedItIsSmaller() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let corner = (x: 340.0, y: 75.0)  // in the selection control
        #expect(try window.colour(corner.x, corner.y) != numbers(Tokens.Colour.bg3))
        try await window.move(to: "Everything, 2 tracks")
        try await until { try window.colour(corner.x, corner.y) == numbers(Tokens.Colour.bg3) }

        let play = CGRect(x: 150, y: 599, width: 100, height: 2)
        let atRest = try window.edges(in: play)
        window.send(.leftMouseDown, at: CGPoint(x: 200, y: 600))
        try await until { try window.edges(in: play) < atRest }
        #expect(abs(try window.edges(in: play) - atRest * 0.96) <= 1)
        window.send(.leftMouseUp, at: CGPoint(x: 200, y: 600))
        try await until { try window.edges(in: play) == atRest }
    }

    @Test func whatCannotBePressedIsDimmed() async throws {
        let window = await openWindow(for: try await open([left, right]))
        let (previous, next) = try (
            window.brightest(in: window.place(of: "Previous")),
            window.brightest(in: window.place(of: "Next"))
        )
        #expect(next == numbers(Tokens.Colour.text1))
        // Beside its icon, for the button has no colour of its own.
        let place = try window.place(of: "Previous")
        let ground = try window.colour(place.midX, place.midY - 12)
        let dimmed = zip(next, ground).map { Int(Double($0) * 0.4 + Double($1) * 0.6) }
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

    // MARK: The name goes with the sound

    @Test func theNextNameIsThereAtOnceAndTheOneBeforeLeaves() async throws {
        let window = await openWindow(for: try await open([left, right]))
        try await window.click("Next")
        #expect(window.has("right"))
        #expect(!window.has("left"))
        // Then nothing is left of it.
        let place = CGRect(x: 24, y: 360, width: 352, height: 72)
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
                id: $0, name: $0, category: "", mood: "", isLiked: false, length: 1, loudness: nil,
                tempo: nil, beats: [])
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
