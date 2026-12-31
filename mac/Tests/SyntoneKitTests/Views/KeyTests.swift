import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The keys of the player and the focus, with the cases of the web app: `web/browser/keys.spec.ts`.
@MainActor @Suite final class KeyTests: WindowSuite {
    typealias Key = TestWindow.Key

    @Test func eachKeyDoesItsPart() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)

        await window.press(.space)
        #expect(player.isPlaying)
        await window.press(.right)
        #expect(player.track?.name == "right")
        await window.press(.left)
        #expect(player.track?.name == "left")
        await window.press(.space)
        #expect(!player.isPlaying)
        await window.press(.like)
        #expect(player.track?.isLiked == true)
        await window.press(.like)
        #expect(player.track?.isLiked == false)
        for (key, strength) in zip(Key.steps, PulseStrength.allCases) {
            await window.press(key)
            #expect(player.pulse == strength)
        }
    }

    /// macOS puts the focus on a control when a window opens. That shows nowhere, and Space plays.
    @Test func theFirstSpacePlaysThoughMacOSHasPutTheFocusSomewhere() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        #expect(window.window.firstResponder !== window.window)
        #expect(try window.focused() == nil)
        await window.press(.space)
        #expect(player.isPlaying)
        #expect(!window.isPickerOpen)
    }

    /// Caps Lock is none, and the arrows have flags of their own.
    @Test func aKeyWithAModifierIsNoPressAndOneThatIsHeldDownIsOne() async throws {
        let player = try await open([left, right, both])
        let window = await openWindow(for: player)
        for modifier in [NSEvent.ModifierFlags.command, .control, .option, .shift] {
            #expect(PlayerKey(event("l", 37, modifier)) == nil)
            #expect(PlayerKey(event("\u{F703}", 124, [modifier, .function, .numericPad])) == nil)
        }
        #expect(PlayerKey(event("L", 37, .capsLock)) == .like)
        #expect(PlayerKey(event("\u{F703}", 124, [.function, .numericPad])) == .next)

        for key in [Key.space, .like, .right] { await window.press(key, isHeld: true) }
        #expect(player.isPlaying)
        #expect(player.track?.name == "right")
        await window.press(.left)
        #expect(player.track?.isLiked == true)
    }

    /// Of a Cyrillic keyboard and of a French one.
    @Test func aKeyCountsByItsPlaceWhereItTypesNoLatinLetter() {
        #expect(PlayerKey(event("д", 37)) == .like)
        #expect(PlayerKey(event("&", 18)) == .pulse(.off))
        #expect(PlayerKey(event("'", 21)) == .pulse(.high))
        #expect(PlayerKey(event("n", 37)) == nil)  // Dvorak, which has its L elsewhere
        #expect(PlayerKey(event("l", 35)) == .like)
        #expect(PlayerKey(event("5", 23)) == nil)
        #expect(PlayerKey(event("0", 29)) == nil)
    }

    private func event(
        _ types: String, _ code: UInt16, _ modifiers: NSEvent.ModifierFlags = []
    ) -> NSEvent {
        NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0,
            windowNumber: 0, context: nil, characters: types, charactersIgnoringModifiers: types,
            isARepeat: false, keyCode: code)!
    }

    @Test func tabGoesThroughAllControlsInTheirOrderAndShowsWhereItIs() async throws {
        let player = try await open([left, right, both])
        player.next()
        let window = await openWindow(for: player)
        let controls = [
            "Everything, 3 tracks", "Show tracks", "Like", "Not for me", "Previous", "Play", "Next",
            "Volume", "Quit Syntone",
        ]
        for name in controls + controls.prefix(1) {
            await window.press(.tab)
            #expect(try window.focused() == name)
        }
        // A click hides it.
        await window.click(at: CGPoint(x: 200, y: 270))
        #expect(try window.focused() == nil)
    }

    @Test func spacePressesTheControlThatShowsTheFocusAndElsePlays() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        // A click leaves the focus there, without showing it.
        try await window.click("Like")
        #expect(player.track?.isLiked == true)
        await window.press(.space)
        #expect(player.isPlaying)
        await window.press(.space)
        #expect(!player.isPlaying)
        #expect(player.track?.isLiked == true)

        try await focus("Like", in: window)
        await window.press(.space)
        #expect(player.track?.isLiked == false)
        await window.press(.enter)
        #expect(player.track?.isLiked == true)
        #expect(!player.isPlaying)
        // The other keys are the player's there too.
        await window.press(.right)
        #expect(player.track?.name == "right")
        await window.press(.like)
        #expect(player.track?.isLiked == true)
    }

    @Test func onTheVolumeTheArrowsAreItsOwnAndTheOtherKeysThePlayers() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try await focus("Volume", in: window)
        await window.press(.left, times: 2)
        await window.press(.right)
        #expect(player.volume == 99)
        await window.press(.left, isHeld: true)
        #expect(player.volume == 95)
        #expect(player.track?.name == "left")

        await window.press(Key.steps[1])
        #expect(player.pulse == .low)
        await window.press(.like)
        #expect(player.track?.isLiked == true)
        await window.press(.space)
        #expect(player.isPlaying)
        #expect(player.volume == 95)

        // After a click on it nothing says that the arrows are its own.
        let slider = try window.slider()
        await window.click(at: CGPoint(x: slider.midX, y: slider.midY))
        #expect(abs(player.volume - 50) < 1)
        await window.press(.right)
        #expect(player.track?.name == "right")
        #expect(abs(player.volume - 50) < 1)
    }

    /// The next Space would play otherwise.
    @Test func previousKeepsTheFocusWhenItHasLedToTheFirstTrack() async throws {
        let player = try await open([left, right])
        player.next()
        let window = await openWindow(for: player)
        try await focus("Previous", in: window)
        await window.press(.space)
        #expect(player.track?.name == "left")
        try await until { try window.focused() == "Previous" }
        await window.press(.space)
        #expect(player.track?.name == "left")
        #expect(!player.isPlaying)
        await window.press(.tab)
        #expect(try window.focused() == "Play")
    }

    @Test func withoutATrackTheKeysDoNothing() async throws {
        let player = try await open([])
        let window = await openWindow(for: player)
        for key in [Key.space, .right, .left, .like] { await window.press(key) }
        #expect(!player.isPlaying)
        #expect(player.track == nil)
        #expect(try !window.part("Play").isEnabled)
    }

    private func focus(_ name: String, in window: TestWindow) async throws {
        for _ in 0..<12 where try window.focused() != name { await window.press(.tab) }
        try #require(try window.focused() == name)
    }

    // MARK: Done with it

    /// Esc calls off one thing at a time, and closes it when there is none.
    @Test func escClosesItOnceThereIsNothingElseToCallOff() async throws {
        let window = await openWindow(for: try await open([left, right]))
        var closed = 0
        (window.window as? PlayerWindow)?.onDone = { closed += 1 }
        try await window.click("Not for me")
        await window.press(.escape, isHeld: true)
        #expect(!window.has("Remove?") && closed == 0)
        try await window.click("Everything, 2 tracks")
        await window.press(.escape, isHeld: true)
        #expect(!window.isPickerOpen && closed == 0)
        await window.press(.escape, isHeld: true)
        #expect(closed == 1)
        #expect(window.beeps == 0)
    }

    /// macOS finds the key by the menu, and asks the window whether it can be closed.
    @Test func cmdWClosesItAndCmdQQuits() async throws {
        let window = await openWindow(for: try await open([left])).window
        var closed = 0
        (window as? PlayerWindow)?.onDone = { closed += 1 }
        let keys = try #require(NSMenu.main().items.first?.submenu?.items)
        #expect(keys.map(\.keyEquivalent) == ["w", "q"])
        #expect(keys.allSatisfy { $0.keyEquivalentModifierMask == .command })
        #expect(keys.last?.action == #selector(NSApplication.terminate))
        #expect(window.validateMenuItem(keys[0]))
        window.perform(keys[0].action, with: nil)
        #expect(closed == 1)
    }

    // MARK: The beep of macOS

    @Test func onlyAKeyThatMeansNothingBeeps() async throws {
        let window = await openWindow(for: try await open([left, right]))
        await window.press(Key(types: "x", code: 7), isHeld: true)
        #expect(window.beeps == 1)
        await window.press(.right, .command)
        #expect(window.beeps == 2)
    }

    /// Also where there is nothing for it to do, and as often as it repeats itself.
    @Test func aKeyOfThePlayerNeverBeeps() async throws {
        let keys = [Key.left, .space, .right, .like, .escape, .tab] + Key.steps
        for tracks in [[left, right], []] {
            let window = await openWindow(for: try await open(tracks))
            for key in keys {
                await window.press(key, isHeld: true)
                #expect(window.beeps == 0, "\(key) with \(tracks.count) tracks")
            }
            window.close()
            try folder.removeLibrary()
        }
    }

    @Test func aKeyOnAControlNeverBeeps() async throws {
        let player = try await open([left, right])
        player.next()
        let window = await openWindow(for: player)
        for _ in 0..<8 {
            await window.press(.tab)
            // After the picker or the track list was open, all comes back in a moment.
            try await until { try window.focused() != nil }
            let name = try #require(try window.focused())
            let isVolume = name == "Volume"
            for key in [Key.space] + (isVolume ? [.left, .right, .up, .down] : [.enter]) {
                await window.press(key, isHeld: true)
                #expect(window.beeps == 0, "\(key) on \(name)")
            }
            await window.press(.escape, times: 2)
            #expect(window.beeps == 0, "Esc on \(name)")
        }
    }

    // MARK: Not for me

    @Test func theFirstPressAsksAndTheSecondRemoves() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try await window.click("Not for me")
        #expect(window.has("Remove?"))
        #expect(player.track?.name == "left")
        // As in the design's components: a pill as high as the button, up to the same edge.
        let place = try window.place(of: "Remove?")
        #expect(place.maxX == 376 && place.height == 44 && place.width > 100)
        try await window.click("Remove?")
        #expect(names(player) == ["right"])
        #expect(window.has("Not for me"))
    }

    @Test func aDoubleClickAndAKeyThatIsHeldDownOnlyAsk() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try await window.click("Not for me", times: 2)
        #expect(window.has("Remove?"))
        await window.press(.escape)

        try await focus("Not for me", in: window)
        await window.press(.space, isHeld: true)
        #expect(names(player) == ["left", "right"])
        #expect(window.has("Remove?"))
        #expect(!player.isPlaying)
        #expect(try window.focused() == "Remove?")
        await window.press(.space)
        #expect(names(player) == ["right"])
        #expect(try window.focused() == "Not for me")
    }

    @Test func escAClickElsewhereAnotherTrackAnd4SecondsCallItOff() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        let ways: [() async throws -> Void] = [
            { await window.press(.escape) },
            { await window.click(at: CGPoint(x: 200, y: 270)) },
            { try await window.click("Next") },
            { await window.press(.left) },
            { await window.press(.right) },
            { [time] in
                try await until { time.isAwaited(within: .seconds(4)) }
                time.pass(.seconds(4))
            },
        ]
        for (i, callOff) in ways.enumerated() {
            try await window.click("Not for me")
            #expect(window.has("Remove?"), "\(i)")
            try await callOff()
            try await until { window.has("Not for me") }
        }
        #expect(names(player) == ["left", "right"])
    }
}
