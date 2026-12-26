import AppKit
import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The folder for them, when they were asked for.
private let pictures = ProcessInfo.processInfo.environment["MAC_PICTURES"].map {
    URL(filePath: $0, directoryHint: .isDirectory)
}

/// `make mac-pictures`: the window in each of its states as a PNG, and beside it the frame of the design
/// that has the same state. It is no test, for whoever looks at them judges, and `make check-mac` leaves
/// it out.
@MainActor @Suite(.enabled(if: pictures != nil), .serialized)
final class Pictures: PlayerSuite {
    /// That of the drawn background, which stands still so that each picture has the same moment: the first.
    private let sceneryTime = TestTime()

    /// The sample data of the frames. The first one is over already, so that there is one to go back to.
    private static let tracks =
        [track("Low Tide"), track("Slow Lantern", isLiked: true)]
        + ["Harbor Light", "Paper Moons"].map { track($0) }

    private static func track(
        _ name: String, _ category: String = "Cinematic", _ mood: String = "Calm",
        isLiked: Bool = false, id: String? = nil
    ) -> TestTrack {
        TestTrack(
            name: name, category: category, mood: mood, isLiked: isLiked,
            sound: Noise(frames: 48_000, level: 0, right: 0),
            // The frames have drawn the background of `Slow Lantern` from its name.
            ownID: id ?? name)
    }

    private func openWindow(
        of tracks: [TestTrack] = Pictures.tracks, plays: Bool = true,
        selection: String = "category = 'Cinematic', mood = 'Calm'",
        played: Duration = .seconds(5047), reducesMotion: Bool = false
    ) async throws -> (Player, TestWindow) {
        folder.defaults.set(62.0, forKey: "volume")
        let player = try await open(
            tracks, selection: "\(selection), pulse = 'Medium'", played: played)
        if tracks.count > 1 { player.next() }
        if plays { player.play() }
        let window = window(for: player, reducesMotion: reducesMotion)
        await window.rest()
        return (player, window)
    }

    private func window(for player: Player, reducesMotion: Bool = false) -> TestWindow {
        TestWindow(
            for: player, question: TwoSteps(time: time.time), time: sceneryTime.time,
            reducesMotion: reducesMotion)
    }

    /// Once nothing moves any more.
    private func take(_ name: String, of window: TestWindow, beside frame: String? = nil)
        async throws
    {
        defer { window.close() }
        // The scrim under the picker has come by then, and the fields have hardly moved.
        if window.isPickerOpen { sceneryTime.pass(.milliseconds(1200)) }
        var picture = try window.picture()
        while true {
            try await Task.sleep(for: .milliseconds(400))
            let next = try window.picture()
            if next.tiffRepresentation == picture.tiffRepresentation { break }
            picture = next
        }
        try write(picture, name)
        guard let frame else { return }
        let size = window.isPopover ? CGSize(width: 360, height: 300) : PlayerWindow.size
        let drawn = try await Self.render(frame, size: size)
        if window.isPopover { picture = Self.inFrame06(picture) }
        try write(Self.sideBySide(drawn, picture), "\(name)-beside-\(frame)")
    }

    private func write(_ picture: NSBitmapImageRep, _ name: String) throws {
        let folder = try #require(pictures)
        let data = try #require(picture.representation(using: .png, properties: [:]))
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: folder.appending(path: "\(name).png"))
    }

    /// Chrome draws the frame, as `docs/design/README.md` says.
    private static func render(_ frame: String, size: CGSize) async throws -> NSBitmapImageRep {
        let page = MusicFolder.repository.appending(path: "docs/design/html/\(frame).html")
        return try await Chrome.picture(of: page, size: size, scale: 2)
    }

    /// The popover where the frame has it, for its arrow and its edge are those of macOS.
    private static func inFrame06(_ popover: NSBitmapImageRep) -> NSBitmapImageRep {
        canvas(720, 600) {
            NSColor(srgbRed: 12 / 255, green: 10 / 255, blue: 9 / 255, alpha: 1).setFill()
            CGRect(x: 0, y: 0, width: 720, height: 600).fill()
            popover.draw(
                in: CGRect(
                    x: 40, y: 600 - 76 - popover.pixelsHigh, width: popover.pixelsWide,
                    height: popover.pixelsHigh))
        }
    }

    private static func sideBySide(_ one: NSBitmapImageRep, _ other: NSBitmapImageRep)
        -> NSBitmapImageRep
    {
        let (width, height) = (one.pixelsWide, one.pixelsHigh)
        return canvas(2 * width + 40, height) {
            one.draw(in: CGRect(x: 0, y: 0, width: width, height: height))
            other.draw(in: CGRect(x: width + 40, y: 0, width: width, height: height))
        }
    }

    private static func canvas(_ width: Int, _ height: Int, draw: () -> Void) -> NSBitmapImageRep {
        let canvas = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!.retagging(with: .sRGB)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: canvas)
        draw()
        NSGraphicsContext.restoreGraphicsState()
        return canvas
    }

    // MARK: What the frames have

    @Test func playing() async throws {
        let (_, window) = try await openWindow()
        try await take("playing", of: window, beside: "01-mac-playing")
    }

    @Test func paused() async throws {
        let (_, window) = try await openWindow(plays: false)
        try await take("paused", of: window, beside: "02-mac-paused")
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
        try await take("picker", of: window, beside: "03-mac-picker")
    }

    private func openNothing() async throws -> (Player, TestWindow) {
        try await openWindow(
            of: Self.library, plays: false, selection: "category = 'Classical', mood = 'Driving'")
    }

    @Test func nothingMatches() async throws {
        let (_, window) = try await openNothing()
        try await take("nothing-matches", of: window, beside: "04-mac-nothing-matches")
    }

    @Test func emptyLibrary() async throws {
        let (_, window) = try await openWindow(
            of: [], plays: false, selection: "category = NULL, mood = NULL", played: .zero)
        try await take("empty-library", of: window, beside: "05-mac-empty-library")
    }

    private func popover(for player: Player) async -> TestWindow {
        let popover = TestWindow(
            popover: PopoverContent(for: player, close: {}, open: {}, quit: {}))
        await popover.rest()
        return popover
    }

    @Test func menuBarPopover() async throws {
        let (player, window) = try await openWindow()
        window.close()
        try await take(
            "menu-bar-popover", of: popover(for: player), beside: "06-mac-menu-bar-popover")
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
                image.draw(in: place.insetBy(dx: 10, dy: 4))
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

    @Test(arguments: ["Cinematic · Calm, 4 tracks", "Low", "Not for me", "Pause", "Next"])
    func hover(name: String) async throws {
        let (_, window) = try await openWindow()
        try await window.move(to: name)
        try await take("hover-\(name.prefix { $0.isLetter })", of: window)
    }

    @Test func pressed() async throws {
        let (_, window) = try await openWindow()
        try await window.move(to: "Pause")
        window.send(.leftMouseDown, at: CGPoint(x: 200, y: 600))
        await window.rest()
        try await take("pressed-Pause", of: window)
    }

    @Test(arguments: [1, 3, 7, 9, 11]) func focus(tabs: Int) async throws {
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

    @Test(arguments: ["Play", "Next", "Like", "Low", "Open Syntone", "Quit"])
    func hoverInThePopover(name: String) async throws {
        let (player, window) = try await openWindow(plays: false)
        window.close()
        let popover = await popover(for: player)
        try await popover.move(to: name)
        try await take("popover-hover-\(name.prefix { $0.isLetter })", of: popover)
    }

    @Test(arguments: [1, 3, 6, 8]) func focusInThePopover(tabs: Int) async throws {
        let (player, window) = try await openWindow()
        window.close()
        let popover = await popover(for: player)
        await popover.press(.tab, times: tabs)
        try await take("popover-focus-\(tabs)", of: popover)
    }

    // MARK: What no frame has

    @Test func popoverWithALongName() async throws {
        let (player, window) = try await openWindow(
            of: [
                Self.track(
                    "The long way home through the harbour, past the lanterns, with rain on every roof",
                    "Contemporary orchestral music", "Contemplative and slow")
            ], selection: "category = NULL, mood = NULL")
        window.close()
        try await take("popover-long-name", of: popover(for: player))
    }

    @Test func popoverWhenNothingMatches() async throws {
        let (player, window) = try await openNothing()
        window.close()
        try await take("popover-nothing-matches", of: popover(for: player))
    }

    @Test func popoverOfAnEmptyLibrary() async throws {
        try await take("popover-empty-library", of: popover(for: await start()))
    }

    @Test func popoverNotSaved() async throws {
        let (player, window) = try await openWindow()
        window.close()
        try folder.run("UPDATE meta SET schema_version = 4")
        let popover = await popover(for: player)
        try await popover.click("Like")
        try await saved(player)
        try await take("popover-not-saved", of: popover)
    }

    @Test func popoverRefused() async throws {
        try folder.addLibrary(of: Self.tracks)
        try folder.run("UPDATE meta SET schema_version = 4")
        try await take("popover-refused", of: popover(for: await start()))
    }

    @Test func tenHours() async throws {
        let (_, window) = try await openWindow(played: .seconds(43_384))
        try await take("ten-hours", of: window)
    }

    @Test func longNames() async throws {
        let (category, mood) = ("Contemporary orchestral music", "Contemplative and slow")
        let name =
            "The long way home through the harbour, past the lanterns, with rain on every roof"
        let (_, window) = try await openWindow(
            of: [Self.track(name, category, mood)],
            selection: "category = '\(category)', mood = '\(mood)'")
        try await take("long-names", of: window)
    }

    @Test func notSaved() async throws {
        let (player, window) = try await openWindow()
        try folder.run("UPDATE meta SET schema_version = 4")
        try await window.click("Like")
        try await saved(player)
        try await take("not-saved", of: window)
    }

    @Test func refusedWhileItPlays() async throws {
        let (player, window) = try await openWindow()
        try folder.run("UPDATE meta SET schema_version = 4")
        try await look(player)
        try await take("refused-while-it-plays", of: window)
    }

    @Test func refused() async throws {
        try folder.addLibrary(of: Self.tracks)
        try folder.run("UPDATE meta SET schema_version = 4")
        let window = window(for: await start())
        try await take("refused", of: window)
    }

    @Test func cannotBePlayed() async throws {
        try folder.addLibrary(of: Self.tracks)
        for track in Self.tracks { try FileManager.default.removeItem(at: folder.audio(of: track)) }
        let player = await start()
        player.play()
        try await until { player.isBroken }
        try await take("cannot-be-played", of: window(for: player))
    }

    @Test func favouritesWithoutALike() async throws {
        let (_, window) = try await openWindow(
            of: [Self.track("Low Tide")], plays: false, selection: "favourites = 1")
        try await take("no-favourites", of: window)
    }

    @Test func nothingMatchesWithLongNames() async throws {
        let (category, mood) = ("Contemporary orchestral music", "Contemplative and slow")
        try folder.addLibrary(of: Self.library)
        try folder.setKinds(
            categories: ["Electronic", "Classical", category], moods: ["Calm", "Steady", mood])
        try folder.run("UPDATE player SET category = '\(category)', mood = '\(mood)'")
        let window = window(for: await start())
        try await take("nothing-matches-long-names", of: window)
    }

    @Test func pickerWithLongNames() async throws {
        let (category, mood) = ("Contemporary orchestral music", "Contemplative and slow")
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
        let window = window(for: await start())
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
