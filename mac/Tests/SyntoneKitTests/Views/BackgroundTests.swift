import AppKit
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The drawn background in the window. `SceneryTests` has its rules, and `BackdropLayerTests` its colours.
@MainActor @Suite final class BackgroundTests: WindowSuite {
    private let cinematic = PlayerSuite.tone("cinematic", 0.5, 0, category: "Cinematic")

    private func background(of window: TestWindow) throws -> BackgroundView {
        func find(in view: NSView) -> BackgroundView? {
            view as? BackgroundView ?? view.subviews.lazy.compactMap(find).first
        }
        return try #require(window.window.contentView.flatMap(find))
    }

    /// In steps as small as those of a clock. After each it waits until what was due then is drawn.
    private func pass(_ duration: Duration, of view: BackgroundView, in steps: Int = 100)
        async throws
    {
        for _ in 0..<steps {
            sceneryTime.pass(duration / steps)
            let now = sceneryTime.time.now()
            try await until { view.next.map { $0 > now } ?? true }
        }
    }

    @Test func itFillsTheWholeWindowBehindTheTitleBarToo() async throws {
        let window = await openWindow(for: try await open([left]))
        let view = try background(of: window)
        #expect(view.convert(view.bounds, to: nil) == CGRect(x: 0, y: 0, width: 400, height: 700))
        #expect(view.frames > 0)
    }

    /// Between the name and the buttons, and beside the clock. `WebPicture` has more spots, in Display P3.
    @Test func itsUpperEdgeIsThatOfThePicture() async throws {
        let track = Self.tone("one", 0.5, 0, category: "Cinematic", id: "Slow Lantern")
        let player = try await open([track])
        player.play()
        let window = await openWindow(for: player)
        // As Chrome draws them in frame 01, in sRGB.
        for (x, y, expected) in [
            (8.0, 180.0, [40, 40, 55]), (392, 240, [17, 30, 48]), (8, 420, [22, 20, 19]),
            (330, 690, [22, 37, 52]),
        ] {
            let colour = try window.colour(x, y)
            #expect(zip(colour, expected).allSatisfy { abs($0 - $1) <= 2 }, "\(x), \(y): \(colour)")
        }
        #expect(try background(of: window).layer?.contentsAreFlipped() == true)
    }

    @Test func itShowsWhatThePlayerDoes() async throws {
        let player = try await open([left, cinematic])
        let window = await openWindow(for: player)
        let view = try background(of: window)
        #expect(view.state.track == left.id && view.state.hue == 200)
        #expect(view.state.isPaused && !view.state.isPickerOpen && !view.state.reducesMotion)

        await window.press(.space)
        try await until { !view.state.isPaused }
        await window.press(.right)
        try await until { view.state.track == cinematic.id }
        #expect(view.state.hue == 285)
        #expect(view.state.fade == player.fade)
        try await window.click("Everything, 2 tracks")
        try await until { view.state.isPickerOpen }
        await window.press(.escape)
        try await until { !view.state.isPickerOpen }
    }

    @Test func theFadeIsThatOfTheSound() async throws {
        let short = Self.tone("short", 0.5, 0, seconds: 6)
        let player = try await open([short, right])
        let view = try background(of: await openWindow(for: player))
        player.play()
        try await ready(player)
        _ = try record(5 * second)
        try await until { view.state.track == right.id }
        #expect(view.state.fade == player.fade)
        #expect(player.fade > 1)
    }

    @Test func withoutATrackThereAreOnlyTheRings() async throws {
        try folder.addLibrary(of: [left])
        let player = player()
        let view = try background(of: await openWindow(for: player))
        #expect(view.state.track == nil && !view.state.isPaused)  // nothing is read yet
        await player.load()
        try await until { view.state.track == left.id }

        try folder.run("UPDATE player SET favourites = 1")
        let rings = try background(of: await openWindow(for: await start()))
        #expect(rings.state.track == nil && !rings.state.isPaused)
    }

    // MARK: How often it is drawn

    @Test func itIsDrawnTwiceASecondAndDuringAFadeTenTimes() async throws {
        let player = try await open([left, right])
        player.play()
        let window = await openWindow(for: player)
        let view = try background(of: window)
        let before = view.frames
        try await pass(.seconds(10), of: view, in: 400)
        #expect((19...20).contains(view.frames - before))

        // The fade begins at once, and not with the next frame of the drift.
        try await pass(.milliseconds(150), of: view, in: 10)
        await window.press(.right)
        try await until { view.state.track == right.id }
        let drifting = view.frames
        try await pass(.milliseconds(100), of: view, in: 10)
        #expect(view.frames > drifting)
        try await pass(.milliseconds(900), of: view, in: 90)
        #expect((9...11).contains(view.frames - drifting))
    }

    @Test func pausedItIsNotDrawnAgainOnceItHasFaded() async throws {
        let player = try await open([left])
        player.play()
        let window = await openWindow(for: player)
        let view = try background(of: window)
        await window.press(.space)
        try await until { view.state.isPaused }
        let before = view.frames
        try await pass(.seconds(2), of: view)
        #expect((11...14).contains(view.frames - before))
        let still = view.frames
        try await pass(.seconds(100), of: view)
        #expect(view.frames == still)

        await window.press(.space)
        try await until { !view.state.isPaused }
        try await pass(.seconds(1), of: view)
        #expect(view.frames > still + 5)  // it fades back
    }

    @Test func whereNobodySeesTheWindowNothingIsDrawn() async throws {
        let player = try await open([left])
        player.play()
        let window = await openWindow(for: player)
        let view = try background(of: window)
        try await pass(.seconds(1), of: view)
        window.isSeen = false
        let hidden = view.frames
        try await pass(.seconds(100), of: view)
        #expect(view.frames == hidden)

        window.isSeen = true
        try await pass(.seconds(1), of: view)
        #expect(view.frames >= hidden + 2)
    }

    @Test func whereNobodySeesTheWindowAnotherTrackIsDrawnOnceSoThatItIsThere() async throws {
        let player = try await open([left, right])
        player.play()
        let window = await openWindow(for: player)
        let view = try background(of: window)
        window.isSeen = false
        let hidden = view.frames
        player.next()
        try await until { view.state.track == right.id }
        try await pass(.seconds(100), of: view)
        #expect(view.frames == hidden + 1)
    }

    @Test func withReduceMotionItIsDrawnOnlyWhenSomethingChanges() async throws {
        let player = try await open([left, right])
        player.play()
        let view = try background(of: await openWindow(for: player, reducesMotion: true))
        #expect(view.state.reducesMotion)
        let before = view.frames
        try await pass(.seconds(100), of: view)
        #expect(view.frames == before)
        player.next()
        try await until { view.state.track == right.id }
        try await pass(.seconds(100), of: view)
        #expect(view.frames == before + 1)
    }
}
