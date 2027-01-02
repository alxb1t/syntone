import AppKit
import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The folder for them, when they were asked for.
private let pictures = ProcessInfo.processInfo.environment["MAC_PICTURES"].map {
    URL(filePath: $0, directoryHint: .isDirectory)
}

/// `make mac-pictures`: the window in each of its states as a PNG. It is no test, for whoever looks at them judges, and `make check-mac` leaves
/// it out.
@MainActor @Suite(.enabled(if: pictures != nil), .serialized)
final class Pictures: WindowSuite {
    /// The sample data of the frames. The first one is over already, so that there is one to go back to.
    private static let tracks =
        [track("Low Tide"), track("Slow Lantern", isLiked: true)]
        + ["Harbor Light", "Paper Moons"].map { track($0) }

    private static func track(
        _ name: String, _ category: String = "Cinematic", _ mood: String = "Calm",
        isLiked: Bool = false, isNew: Bool = false, id: String? = nil
    ) -> TestTrack {
        TestTrack(
            name: name, category: category, mood: mood, isLiked: isLiked, isHeard: !isNew,
            sound: Noise(frames: 48_000, level: 0, right: 0),
            // The frames have drawn the background of `Slow Lantern` from its name.
            ownID: id ?? name)
    }

    private func openWindow(
        of tracks: [TestTrack] = Pictures.tracks, plays: Bool = true,
        selection: String = "category = 'Cinematic', mood = 'Calm'",
        played: Duration = .seconds(5047), reducesMotion: Bool = false,
        increasesContrast: Bool = false
    ) async throws -> (Player, TestWindow) {
        folder.defaults.set(62.0, forKey: "volume")
        let player = try await open(
            tracks, selection: selection, pulse: .medium, played: played)
        if tracks.count > 1 { player.next() }
        if plays { player.play() }
        let window = await openWindow(
            for: player, reducesMotion: reducesMotion, increasesContrast: increasesContrast)
        return (player, window)
    }

    /// Once nothing moves any more.
    private func take(_ name: String, of window: TestWindow) async throws {
        defer { window.close() }
        // The background stands still, so that each picture has the same moment of it: the first. But the
        // scrim under the picker has come by then, and the fields have hardly moved.
        if window.isPickerOpen || window.isListOpen { sceneryTime.pass(.milliseconds(1200)) }
        var picture = try window.picture()
        while true {
            try await Task.sleep(for: .milliseconds(400))
            let next = try window.picture()
            if next.tiffRepresentation == picture.tiffRepresentation { break }
            picture = next
        }
        try write(picture, name)
    }

    private func write(_ picture: NSBitmapImageRep, _ name: String) throws {
        let folder = try #require(pictures)
        let data = try #require(picture.representation(using: .png, properties: [:]))
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: folder.appending(path: "\(name).png"))
    }

    private static func canvas(_ width: Int, _ height: Int, draw: () -> Void) -> NSBitmapImageRep {
        let canvas = NSBitmapImageRep.empty(width, height)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: canvas)
        draw()
        NSGraphicsContext.restoreGraphicsState()
        return canvas
    }

    // MARK: The states of the player

    @Test func playing() async throws {
        let (_, window) = try await openWindow()
        try await take("playing", of: window)
    }

    @Test func paused() async throws {
        let (_, window) = try await openWindow(plays: false)
        try await take("paused", of: window)
    }

    /// The library of the frames 03 and 04: so many tracks of each kind, of which 9 are liked.
    private static let library = [
        "Electronic": [4, 5, 3], "Classical": [5, 4, 0], "Cinematic": [4, 4, 6],
    ].sorted { $0.key < $1.key }.flatMap { category, counts in
        zip(["Calm", "Steady", "Driving"], counts).flatMap { mood, count in
            (0..<count).map {
                let name = "\(category) \(mood) \($0)"
                // The one that plays has the background of the frame.
                return track(
                    name, category, mood, isLiked: mood == "Driving",
                    id: name == "Cinematic Calm 1" ? "Slow Lantern" : nil)
            }
        }
    }

    @Test func picker() async throws {
        // The fields of this frame are not on their way.
        let (_, window) = try await openWindow(of: Self.library, reducesMotion: true)
        try await window.click("Cinematic · Calm, 4 tracks")
        try await take("picker", of: window)
    }

    private func openNothing(increasesContrast: Bool = false) async throws -> (Player, TestWindow) {
        try await openWindow(
            of: Self.library, plays: false, selection: "category = 'Classical', mood = 'Driving'",
            increasesContrast: increasesContrast)
    }

    @Test func nothingMatches() async throws {
        let (_, window) = try await openNothing()
        try await take("nothing-matches", of: window)
    }

    @Test func emptyLibrary() async throws {
        let (_, window) = try await openWindow(
            of: [], plays: false, selection: "category = NULL, mood = NULL", played: .zero)
        try await take("empty-library", of: window)
    }

    /// Four times as large as on the screen: a light menu bar and a dark one, each at rest and pressed.
    @Test func menuBarItem() async throws {
        let bar = CGSize(width: 36, height: 24)
        let picture = Self.canvas(8 * 4 * 36, 8 * 24) {
            NSGraphicsContext.current?.cgContext.scaleBy(x: 8, y: 8)
            for (i, (ground, ink, pressed)) in [
                (0.93, 0.0, 0.0), (0.93, 0, 0.12), (0.15, 1, 0), (0.15, 1, 0.2),
            ].enumerated() {
                let place = CGRect(origin: CGPoint(x: Double(i) * bar.width, y: 0), size: bar)
                NSColor(white: ground, alpha: 1).setFill()
                place.fill()
                NSColor(white: ink, alpha: pressed).setFill()
                NSBezierPath(
                    roundedRect: place.insetBy(dx: 2, dy: 1), xRadius: 5, yRadius: 5
                ).fill()
                // As macOS colours a template.
                let image = NSImage(size: MenuBarIcon.image.size, flipped: false) {
                    MenuBarIcon.image.draw(in: $0)
                    NSColor(white: ink, alpha: 0.85).setFill()
                    $0.fill(using: .sourceIn)
                    return true
                }
                image.draw(in: place.insetBy(dx: 9.5, dy: 3))
            }
        }
        try write(picture, "menu-bar-item")
    }

    // MARK: The states of the controls: `web/src/parts/round.module.css` has their colours

    @Test func notLiked() async throws {
        let (_, window) = try await openWindow()
        try await window.click("Like")
        try await take("not-liked", of: window)
    }

    @Test func remove() async throws {
        let (_, window) = try await openWindow()
        try await window.click("Not for me")
        try await take("remove", of: window)
    }

    @Test(
        arguments: [
            "Cinematic · Calm, 4 tracks", "Show tracks", "Pulse", "Not for me", "Pause", "Next",
            "Quit Syntone",
        ])
    func hover(name: String) async throws {
        let (_, window) = try await openWindow()
        try await window.move(to: name)
        try await take("hover-\(name.prefix { $0.isLetter })", of: window)
    }

    @Test func pressed() async throws {
        let (_, window) = try await openWindow()
        try await window.move(to: "Pause")
        window.send(.leftMouseDown, at: CGPoint(x: 200, y: 500))
        await window.rest()
        try await take("pressed-Pause", of: window)
    }

    @Test(arguments: [1, 2, 3, 4, 6, 8, 9]) func focus(tabs: Int) async throws {
        let (_, window) = try await openWindow()
        for _ in 1...tabs { await window.press(.tab) }
        try await take("focus-\(tabs)", of: window)
    }

    @Test(arguments: [
        ("Favourites, 9 tracks", "Favourites"), ("Electronic, Steady, 5 tracks", "cell"),
        ("Cinematic, Calm, 4 tracks", "on"),
    ]) func hoverInPicker(name: String, picture: String) async throws {
        let (_, window) = try await openWindow(of: Self.library)
        try await window.click("Cinematic · Calm, 4 tracks")
        try await window.move(to: name)
        try await take("picker-hover-\(picture)", of: window)
    }

    /// On the one that is on, on one like any other, and on the Favourites.
    @Test(arguments: [0, 2, 4]) func focusInPicker(ups: Int) async throws {
        let (_, window) = try await openWindow(of: Self.library)
        await window.press(.tab)
        await window.press(.enter)
        await window.press(.up, times: ups)
        try await take("picker-focus-\(ups)", of: window)
    }

    @Test(arguments: [
        ("Classical · Steady, 4 tracks", "nearest"), ("Classical, 9 tracks", "wider"),
    ])
    func hoverOverAnOffer(name: String, picture: String) async throws {
        let (_, window) = try await openNothing()
        try await window.move(to: name)
        try await take("offer-hover-\(picture)", of: window)
    }

    @Test(arguments: [2, 3]) func focusOnAnOffer(tabs: Int) async throws {
        let (_, window) = try await openNothing()
        await window.press(.tab, times: tabs)
        try await take("offer-focus-\(tabs - 1)", of: window)
    }

    // MARK: The track list

    /// The tracks of the sketch, the newest first, of which the first plays. They are as long as real ones
    /// only in the library: no test has to write five minutes of sound.
    private func openList(
        of tracks: [TestTrack]? = nil, plays: String? = nil, increasesContrast: Bool = false
    ) async throws -> (Player, TestWindow) {
        let sketch = [
            Self.track("Northern Cove", isLiked: true), Self.track("Slow Lantern"),
            Self.track("Paper Moons", isNew: true), Self.track("Long Corridor", isLiked: true),
        ]
        let tracks = tracks ?? sketch
        folder.defaults.set(62.0, forKey: "volume")
        try folder.addLibrary(of: tracks)
        for (i, track) in tracks.enumerated() {
            // One of them as long as none is, for the place that it takes.
            let length = 300 + (i * 4) % 47 + (i == 22 ? 3600 : 0)
            try folder.run("UPDATE tracks SET length = \(length) WHERE id = '\(track.id)'")
        }
        try folder.run("UPDATE player SET category = 'Cinematic', mood = 'Calm'")
        try folder.run("UPDATE moods SET pulse = 'Medium'")
        let player = await start(played: .seconds(5047))
        if let plays { while player.track?.name != plays { player.next() } }
        player.play()
        let window = await openWindow(
            for: player, reducesMotion: true, increasesContrast: increasesContrast)
        return (player, window)
    }

    @Test func trackList() async throws {
        let (_, window) = try await openList()
        try await window.click("Show tracks")
        try await take("track-list", of: window)
    }

    @Test func trackListWhilePaused() async throws {
        let (player, window) = try await openList()
        player.pause()
        await window.press(.tracks)
        try await take("track-list-paused", of: window)
    }

    /// So many that it scrolls, with the track that plays in its middle, and names as long as they come.
    private func openLongList() async throws -> (Player, TestWindow) {
        let tracks = (0..<40).map { i in
            Self.track(
                i % 9 == 4 ? "\(Long.name) \(i)" : "Cinematic Calm \(i)", isLiked: i % 4 == 1,
                isNew: i < 3)
        }
        return try await openList(of: tracks, plays: "Cinematic Calm 20")
    }

    @Test func trackListOfManyTracks() async throws {
        let (_, window) = try await openLongList()
        await window.press(.tracks)
        try await take("track-list-many", of: window)
    }

    @Test func trackListAtItsEnd() async throws {
        let (_, window) = try await openLongList()
        await window.press(.tracks)
        await window.press(.down, times: 19)
        try await take("track-list-end", of: window)
    }

    @Test func focusInTrackList() async throws {
        let (_, window) = try await openList()
        await window.press(.tracks)
        await window.press(.down, times: 2)
        try await take("track-list-focus", of: window)
    }

    @Test(arguments: [("Slow Lantern", "row"), ("Northern Cove", "on"), ("Close", "close")])
    func hoverInTrackList(name: String, picture: String) async throws {
        let (_, window) = try await openList()
        await window.press(.tracks)
        try await window.move(to: name)
        try await take("track-list-hover-\(picture)", of: window)
    }

    @Test func trackListWithLongNames() async throws {
        let (category, mood) = (Long.category, Long.mood)
        let tracks = [
            Self.track(Long.name, category, mood, isLiked: true),
            Self.track("\(Long.name) again", category, mood, isNew: true),
            Self.track("Low Tide", category, mood),
        ]
        folder.defaults.set(62.0, forKey: "volume")
        let player = try await open(
            tracks, selection: "category = '\(category)', mood = '\(mood)'", pulse: .medium)
        let window = await openWindow(for: player, reducesMotion: true)
        await window.press(.tracks)
        try await take("track-list-long-names", of: window)
    }

    // MARK: With Increase Contrast, which the window is told: no setting of the Mac is changed

    @Test func playingWithMoreContrast() async throws {
        let (_, window) = try await openWindow(increasesContrast: true)
        try await take("contrast-playing", of: window)
    }

    @Test func pickerWithMoreContrast() async throws {
        let (_, window) = try await openWindow(
            of: Self.library, reducesMotion: true, increasesContrast: true)
        try await window.click("Cinematic · Calm, 4 tracks")
        try await take("contrast-picker", of: window)
    }

    /// The transport cannot be pressed there.
    @Test func nothingMatchesWithMoreContrast() async throws {
        let (_, window) = try await openNothing(increasesContrast: true)
        try await take("contrast-nothing-matches", of: window)
    }

    @Test func trackListWithMoreContrast() async throws {
        let (_, window) = try await openList(increasesContrast: true)
        try await window.click("Show tracks")
        try await take("contrast-track-list", of: window)
    }

    @Test func notSavedWithMoreContrast() async throws {
        let (player, window) = try await openWindow(increasesContrast: true)
        try folder.run("UPDATE meta SET schema_version = 5")
        try await window.click("Like")
        try await saved(player)
        try await take("contrast-not-saved", of: window)
    }

    // MARK: What is rare

    @Test func tenHours() async throws {
        let (_, window) = try await openWindow(played: .seconds(43_384))
        try await take("ten-hours", of: window)
    }

    @Test func longNames() async throws {
        let (category, mood) = (Long.category, Long.mood)
        let (_, window) = try await openWindow(
            of: [Self.track(Long.name, category, mood)],
            selection: "category = '\(category)', mood = '\(mood)'")
        try await take("long-names", of: window)
    }

    @Test func notSaved() async throws {
        let (player, window) = try await openWindow()
        try folder.run("UPDATE meta SET schema_version = 5")
        try await window.click("Like")
        try await saved(player)
        try await take("not-saved", of: window)
    }

    @Test func refusedWhileItPlays() async throws {
        let (player, window) = try await openWindow()
        try folder.run("UPDATE meta SET schema_version = 5")
        try await look(player)
        try await take("refused-while-it-plays", of: window)
    }

    @Test func refused() async throws {
        try folder.addLibrary(of: Self.tracks)
        try folder.run("UPDATE meta SET schema_version = 5")
        let window = await openWindow(for: await start())
        try await take("refused", of: window)
    }

    @Test func cannotBePlayed() async throws {
        try folder.addLibrary(of: Self.tracks)
        for track in Self.tracks { try FileManager.default.removeItem(at: folder.audio(of: track)) }
        let player = await start()
        player.play()
        try await until { player.isBroken }
        try await take("cannot-be-played", of: openWindow(for: player))
    }

    /// Its name is in the notice, and another track plays.
    @Test func oneCannotBePlayed() async throws {
        try folder.addLibrary(of: Self.tracks)
        try FileManager.default.removeItem(at: folder.audio(of: Self.tracks[0]))
        let player = await start(played: .seconds(5047))
        player.play()
        try await ready(player)
        try await take("one-cannot-be-played", of: openWindow(for: player))
    }

    /// As much as can be told at once, of tracks with long names.
    @Test func allThatCanBeTold() async throws {
        let tracks = (1...4).map { Self.track("\(Long.name) \($0)") }
        let player = try await open(tracks)
        for track in tracks[1...2] {
            try FileManager.default.removeItem(at: folder.audio(of: track))
        }
        player.play()
        try await ready(player)
        try folder.run("UPDATE meta SET schema_version = 5")
        player.setPulse(.high)
        for track in tracks { player.setLiked(true, of: track.id) }
        try await saved(player)
        try await look(player)
        try await take("all-that-can-be-told", of: openWindow(for: player))
    }

    @Test func noLibrary() async throws {
        try await take("no-library", of: openWindow(for: await start()))
    }

    @Test func noLibraryWhileItPlays() async throws {
        let (player, window) = try await openWindow()
        try folder.removeLibrary()
        try await look(player)
        try await take("no-library-while-it-plays", of: window)
    }

    @Test func favouritesWithoutALike() async throws {
        let (_, window) = try await openWindow(
            of: [Self.track("Low Tide")], plays: false, selection: "favourites = 1")
        try await take("no-favourites", of: window)
    }

    @Test func nothingMatchesWithLongNames() async throws {
        let (category, mood) = (Long.category, Long.mood)
        try folder.addLibrary(of: Self.library)
        try folder.setKinds(
            categories: ["Electronic", "Classical", category], moods: ["Calm", "Steady", mood])
        try folder.run("UPDATE player SET category = '\(category)', mood = '\(mood)'")
        let window = await openWindow(for: await start())
        try await take("nothing-matches-long-names", of: window)
    }

    @Test func pickerWithLongNames() async throws {
        let (category, mood) = (Long.category, Long.mood)
        let (player, window) = try await openWindow(
            of: Self.library + (0..<120).map { Self.track("\($0)", category, mood) })
        player.choose(.tracks(category: category, mood: mood))
        await window.press(.tab)
        await window.press(.enter)
        try await take("picker-long-names", of: window)
    }

    @Test func pickerOf8By5() async throws {
        let tracks = (0..<40).flatMap { kind in
            (0..<(kind * 7) % 23).map {
                Self.track("\(kind) \($0)", "Category \(kind / 5)", "Mood \(kind % 5)")
            }
        }
        try folder.addLibrary(of: tracks)
        try folder.setKinds(
            categories: (0..<8).map { "Category \($0)" }, moods: (0..<5).map { "Mood \($0)" })
        try folder.run("UPDATE player SET category = 'Category 7', mood = 'Mood 4'")
        let window = await openWindow(for: await start())
        await window.press(.tab)
        await window.press(.enter)
        try await take("picker-8-by-5", of: window)
    }

    @Test func pickerOverNothingToPlay() async throws {
        let (_, window) = try await openNothing()
        try await window.click("Classical · Driving, 0 tracks")
        try await take("picker-when-nothing-matches", of: window)
    }
}
