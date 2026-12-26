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
    /// The sample data of the frames. The first one is over already, so that there is one to go back to.
    private static let tracks =
        [track("Low Tide"), track("Slow Lantern", isLiked: true)]
        + ["Harbor Light", "Paper Moons"].map { track($0) }

    private static func track(
        _ name: String, _ category: String = "Cinematic", _ mood: String = "Calm",
        isLiked: Bool = false
    ) -> TestTrack {
        TestTrack(
            name: name, category: category, mood: mood, isLiked: isLiked,
            sound: Noise(frames: 48_000, level: 0, right: 0))
    }

    private func openWindow(
        of tracks: [TestTrack] = Pictures.tracks, plays: Bool = true,
        selection: String = "category = 'Cinematic', mood = 'Calm'",
        played: Duration = .seconds(5047)
    ) async throws -> (Player, TestWindow) {
        folder.defaults.set(62.0, forKey: "volume")
        let player = try await open(
            tracks, selection: "\(selection), pulse = 'Medium'", played: played)
        if tracks.count > 1 { player.next() }
        if plays { player.play() }
        let window = TestWindow(for: player, question: TwoSteps(time: time.time))
        await window.rest()
        return (player, window)
    }

    /// Once nothing moves any more.
    private func take(_ name: String, of window: TestWindow, beside frame: String? = nil)
        async throws
    {
        defer { window.close() }
        var picture = try window.picture()
        while true {
            try await Task.sleep(for: .milliseconds(400))
            let next = try window.picture()
            if next.tiffRepresentation == picture.tiffRepresentation { break }
            picture = next
        }
        let folder = try #require(pictures)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let data = try #require(picture.representation(using: .png, properties: [:]))
        try data.write(to: folder.appending(path: "\(name).png"))
        guard let frame else { return }
        let drawn = try #require(NSBitmapImageRep(data: Data(contentsOf: Self.render(frame))))
        let both = Self.sideBySide(drawn, picture)
        let beside = try #require(both.representation(using: .png, properties: [:]))
        try beside.write(to: folder.appending(path: "\(name)-beside-\(frame).png"))
    }

    /// Chrome draws the frame, as `docs/design/README.md` says.
    private static func render(_ frame: String) throws -> URL {
        let folder = try #require(pictures)
        let picture = folder.appending(path: "frame-\(frame).png")
        let profile = FileManager.default.temporaryDirectory.appending(path: "syntone-\(UUID())")
        defer { try? FileManager.default.removeItem(at: profile) }
        let page = MusicFolder.repository.appending(path: "docs/design/html/\(frame).html")
        let chrome = Process()
        chrome.executableURL = URL(
            filePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        chrome.arguments = [
            "--headless=new", "--no-first-run", "--hide-scrollbars",
            "--user-data-dir=\(profile.path)", "--force-device-scale-factor=2",
            "--window-size=400,700", "--virtual-time-budget=3000",
            "--screenshot=\(picture.path)", page.absoluteString,
        ]
        chrome.standardError = FileHandle.nullDevice
        try chrome.run()
        chrome.waitUntilExit()
        return picture
    }

    private static func sideBySide(_ one: NSBitmapImageRep, _ other: NSBitmapImageRep)
        -> NSBitmapImageRep
    {
        let (width, height) = (one.pixelsWide, one.pixelsHigh)
        let both = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 2 * width + 40, pixelsHigh: height, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!.retagging(with: .sRGB)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: both)
        one.draw(in: CGRect(x: 0, y: 0, width: width, height: height))
        other.draw(in: CGRect(x: width + 40, y: 0, width: width, height: height))
        NSGraphicsContext.restoreGraphicsState()
        return both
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

    // MARK: What no frame has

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
        let window = TestWindow(for: await start())
        try await take("refused", of: window)
    }

    @Test func cannotBePlayed() async throws {
        try folder.addLibrary(of: Self.tracks)
        for track in Self.tracks { try FileManager.default.removeItem(at: folder.audio(of: track)) }
        let player = await start()
        player.play()
        try await until { player.isBroken }
        try await take("cannot-be-played", of: TestWindow(for: player))
    }

    @Test func nothingMatches() async throws {
        let (_, window) = try await openWindow(
            plays: false, selection: "category = 'Classical', mood = 'Driving'")
        try await take("nothing-matches", of: window)
    }

    @Test func emptyLibrary() async throws {
        let (_, window) = try await openWindow(of: [], plays: false, played: .zero)
        try await take("empty-library", of: window)
    }
}
