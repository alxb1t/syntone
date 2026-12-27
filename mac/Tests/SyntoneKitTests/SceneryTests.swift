import Testing

@testable import SyntoneKit

/// The drawn background as time goes by: `web/browser/background.spec.ts` has the same cases.
@Suite struct SceneryTests {
    private let start = Duration.seconds(1_000_000)

    private func playing(_ track: String? = "one", hue: Double = 285, fade: Double = 4)
        -> Scenery.State
    {
        Scenery.State(track: track, hue: hue, fade: fade)
    }

    private func changed(_ state: Scenery.State, _ change: (inout Scenery.State) -> Void)
        -> Scenery.State
    {
        var state = state
        change(&state)
        return state
    }

    /// The tracks of a frame, and how much of each is seen.
    private func seen(_ frame: Scenery.Frame) -> [String] {
        frame.pictures.map {
            "\($0.track ?? "none") \(($0.opacity * 100).rounded() / 100)"
        }
    }

    @Test func itOpensAsItIsToBe() {
        var state = playing()
        (state.isPaused, state.isPickerOpen) = (true, true)
        var scenery = Scenery(state, at: start)
        let frame = scenery.frame(at: start)
        #expect(seen(frame) == ["one 1.0"])
        #expect(frame.pictures[0].seconds == 0)
        #expect(frame.light == .init(saturation: 0.25, brightness: 0.7))
        #expect(frame.scrim == 0.68)
        #expect(scenery.interval == nil)
    }

    // MARK: The motion

    @Test func itMovesOnlyWhileTheMusicPlaysAndGoesOnFromThere() {
        var scenery = Scenery(playing(), at: start)
        #expect(scenery.frame(at: start + .seconds(30)).pictures[0].seconds == 30)
        #expect(scenery.interval != nil)

        scenery.show(changed(playing()) { $0.isPaused = true }, at: start + .seconds(40))
        #expect(scenery.frame(at: start + .seconds(41)).pictures[0].seconds == 40)
        #expect(scenery.interval == 0.1)  // it fades
        #expect(scenery.frame(at: start + .seconds(5000)).pictures[0].seconds == 40)
        #expect(scenery.interval == nil)

        scenery.show(playing(), at: start + .seconds(6000))
        #expect(scenery.frame(at: start + .seconds(6000)).pictures[0].seconds == 40)
        #expect(scenery.frame(at: start + .seconds(6002)).pictures[0].seconds == 42)
    }

    /// Ten frames a second at most, and fewer while it only drifts, for that is slow.
    @Test func aFadeWantsMoreFramesThanTheDrift() {
        var scenery = Scenery(playing("one"), at: start)
        #expect(scenery.interval == 0.5)
        scenery.show(playing("two", fade: 1), at: start)
        #expect(scenery.interval == 0.1)
        _ = scenery.frame(at: start + .seconds(1))
        #expect(scenery.interval == 0.5)
        scenery.show(changed(playing("two")) { $0.isPickerOpen = true }, at: start + .seconds(1))
        #expect(scenery.interval == 0.1)
    }

    /// Nobody sees a step from one frame to the next of the drift: no colour changes by one of its 255
    /// values, not even for the largest and fastest field at the steepest slope.
    @Test func aFrameOfTheDriftIsNoStep() {
        let sway = Backdrop.Sway(period: 90, phase: 0)
        let (width, smallest) = (1.5 * 400.0, 0.7 * 400 * 0.6)
        let furthest = stride(from: 0, to: 90, by: 0.5).map {
            abs(sway.share(after: $0 + 0.5) - sway.share(after: $0)) * width
        }.max()!
        #expect(furthest < 0.7)
        let brightest = (0..<360).map { hue in
            let field = Backdrop.Field(
                x: 0, y: 0, width: 1, height: 1, rotation: 0, lightness: 0.42, chroma: 0.11,
                hue: Double(hue), alpha: 0.9, across: sway, down: sway)
            return max(field.displayP3.red, field.displayP3.green, field.displayP3.blue)
        }.max()!
        // From the middle of a field to its edge, and through the scrim.
        let slope = brightest * 255 * 0.9 * 0.6 / (smallest / 2)
        #expect(furthest * slope < 1)
    }

    @Test func whereNobodySeesItNothingMovesAndItComesBackWhereItWas() {
        var scenery = Scenery(playing(), at: start)
        scenery.show(changed(playing()) { $0.isSeen = false }, at: start + .seconds(10))
        #expect(scenery.interval == nil)
        scenery.show(playing(), at: start + .seconds(9999))
        #expect(scenery.frame(at: start + .seconds(9999)).pictures[0].seconds == 10)
        #expect(scenery.interval != nil)
    }

    @Test func whatChangesWhereNobodySeesItIsThereAtOnce() {
        var hidden = playing("one")
        hidden.isSeen = false
        var scenery = Scenery(hidden, at: start)
        hidden.track = "two"
        (hidden.isPaused, hidden.isPickerOpen) = (true, true)
        scenery.show(hidden, at: start)
        let frame = scenery.frame(at: start)
        #expect(seen(frame) == ["two 1.0"])
        #expect(frame.light.brightness == 0.7 && frame.scrim == 0.68)
    }

    // MARK: The states

    @Test func pausedItLosesColourAndLightIn1200Milliseconds() {
        var scenery = Scenery(playing(), at: start)
        let paused = changed(playing()) { $0.isPaused = true }
        scenery.show(paused, at: start)
        #expect(scenery.frame(at: start).light == .full)
        let half = scenery.frame(at: start + .milliseconds(600)).light
        #expect(abs(half.saturation - 0.625) < 1e-6 && abs(half.brightness - 0.85) < 1e-6)
        let almost = scenery.frame(at: start + .milliseconds(1199)).light
        #expect(almost.brightness > 0.7)
        #expect(scenery.interval != nil)
        let end = scenery.frame(at: start + .milliseconds(1200)).light
        #expect(end == .init(saturation: 0.25, brightness: 0.7))
        #expect(scenery.interval == nil)
    }

    @Test func playedAgainDuringTheFadeItTurnsBackFromThere() {
        var scenery = Scenery(playing(), at: start)
        scenery.show(changed(playing()) { $0.isPaused = true }, at: start)
        scenery.show(playing(), at: start + .milliseconds(600))
        let turned = scenery.frame(at: start + .milliseconds(600)).light
        #expect(abs(turned.brightness - 0.85) < 1e-6)
        #expect(scenery.frame(at: start + .milliseconds(1800)).light == .full)
    }

    @Test func underThePickerTheScrimIsDarker() {
        var scenery = Scenery(playing(), at: start)
        #expect(scenery.frame(at: start).scrim == 0.4)
        scenery.show(changed(playing()) { $0.isPickerOpen = true }, at: start)
        #expect(abs(scenery.frame(at: start + .milliseconds(600)).scrim - 0.54) < 1e-6)
        #expect(scenery.frame(at: start + .milliseconds(1200)).scrim == 0.68)
        scenery.show(playing(), at: start + .seconds(5))
        #expect(scenery.frame(at: start + .milliseconds(6200)).scrim == 0.4)
    }

    /// As the filters of CSS do it, one after the other.
    @Test func theLightTakesColourAwayAndThenBrightness() {
        let light = Scenery.Light(saturation: 0.25, brightness: 0.7)
        let lit = light.on([0.4, 0.2, 0.6])
        let grey = 0.213 * 0.4 + 0.715 * 0.2 + 0.072 * 0.6
        #expect(abs(lit.x - (grey + (0.4 - grey) * 0.25) * 0.7) < 1e-9)
        #expect(abs(lit.y - (grey + (0.2 - grey) * 0.25) * 0.7) < 1e-9)
        #expect(abs(lit.z - (grey + (0.6 - grey) * 0.25) * 0.7) < 1e-9)
        #expect(Scenery.Light.full.on([0.4, 0.2, 0.6]) == [0.4, 0.2, 0.6])
    }

    // MARK: From one track to the next

    @Test func thePictureFadesIntoTheNextAsLongAsTheSoundDoes() {
        var scenery = Scenery(playing("one"), at: start)
        let change = start + .seconds(100)
        scenery.show(playing("two", fade: 4), at: change)
        #expect(seen(scenery.frame(at: change)) == ["one 1.0", "two 0.0"])
        let later = scenery.frame(at: change + .seconds(1))
        #expect(seen(later) == ["one 1.0", "two 0.25"])
        // Both of them move, the new one from its start.
        #expect(later.pictures.map(\.seconds) == [101, 1])
        #expect(seen(scenery.frame(at: change + .seconds(4))) == ["two 1.0"])
    }

    @Test func pausedItFadesTooAndThenRests() {
        let paused = { (track: String) in changed(playing(track, fade: 1)) { $0.isPaused = true } }
        var scenery = Scenery(paused("one"), at: start)
        scenery.show(paused("two"), at: start)
        #expect(scenery.interval != nil)
        #expect(
            seen(scenery.frame(at: start + .milliseconds(500))) == ["one 1.0", "two 0.5"])
        #expect(seen(scenery.frame(at: start + .seconds(1))) == ["two 1.0"])
        #expect(scenery.interval == nil)
    }

    @Test func aSecondChangeDuringTheFirstLiesOverBoth() {
        var scenery = Scenery(playing("one"), at: start)
        scenery.show(playing("two", fade: 4), at: start)
        scenery.show(playing("three", fade: 1), at: start + .seconds(2))
        #expect(
            seen(scenery.frame(at: start + .milliseconds(2500))) == [
                "one 1.0", "two 0.63", "three 0.5",
            ])
        #expect(seen(scenery.frame(at: start + .seconds(3))) == ["three 1.0"])
    }

    @Test func quickChangesPileUpNoPicturesAndEndWithTheLast() {
        var scenery = Scenery(playing("0"), at: start)
        for i in 1...6 {
            scenery.show(playing("\(i)", fade: 1), at: start + .milliseconds(100 * i))
            #expect(scenery.frame(at: start + .milliseconds(100 * i)).pictures.count <= 3)
        }
        // The first of the fades is over, and the last track has its turn.
        let next = scenery.frame(at: start + .milliseconds(1200))
        #expect(next.pictures.map(\.track) == ["2", "6"])
        #expect(scenery.interval != nil)
        #expect(seen(scenery.frame(at: start + .milliseconds(2200))) == ["6 1.0"])
    }

    @Test func eachPictureHasANumberOfItsOwn() {
        var scenery = Scenery(playing("one"), at: start)
        scenery.show(playing("two"), at: start)
        scenery.show(playing("one"), at: start)
        let numbers = scenery.frame(at: start).pictures.map(\.id)
        #expect(Set(numbers).count == 3)
    }

    @Test func anotherCategoryChangesTheHueOfThePictureThatIsThere() {
        var scenery = Scenery(playing(hue: 285), at: start)
        let before = scenery.frame(at: start + .seconds(7)).pictures
        scenery.show(playing(hue: 25), at: start + .seconds(7))
        let after = scenery.frame(at: start + .seconds(7)).pictures
        #expect(after.map(\.hue) == [25])
        #expect(after.map(\.id) == before.map(\.id))
        #expect(after.map(\.seconds) == before.map(\.seconds))
    }

    @Test func withoutATrackItFadesToTheRingsAndRests() {
        var scenery = Scenery(playing("one"), at: start)
        scenery.show(playing(nil, fade: 1), at: start)
        #expect(scenery.interval != nil)
        let end = scenery.frame(at: start + .seconds(1))
        #expect(seen(end) == ["none 1.0"])
        #expect(end.light == .full)
        #expect(scenery.interval == nil)
    }

    // MARK: Reduce Motion

    @Test func withReduceMotionNothingDriftsAndFadesAreCuts() {
        let still = changed(playing("one")) { $0.reducesMotion = true }
        var scenery = Scenery(still, at: start)
        #expect(scenery.interval == nil)
        #expect(scenery.frame(at: start + .seconds(50)).pictures[0].seconds == nil)
        let next = changed(still) {
            ($0.track, $0.isPaused, $0.isPickerOpen) = ("two", true, true)
        }
        scenery.show(next, at: start + .seconds(50))
        let frame = scenery.frame(at: start + .seconds(50))
        #expect(seen(frame) == ["two 1.0"])
        #expect(frame.light.brightness == 0.7 && frame.scrim == 0.68)
        #expect(scenery.interval == nil)
    }

    @Test func reduceMotionCountsFromWhenItIsTurnedOnOrOffAlsoDuringAFade() {
        var scenery = Scenery(playing("one"), at: start)
        scenery.show(playing("two"), at: start)
        scenery.show(changed(playing("two")) { $0.isPickerOpen = true }, at: start)
        let later = start + .milliseconds(500)
        scenery.show(
            changed(playing("two")) { ($0.isPickerOpen, $0.reducesMotion) = (true, true) },
            at: later)
        let frame = scenery.frame(at: later)
        #expect(seen(frame) == ["two 1.0"])
        #expect(frame.scrim == 0.68)
        #expect(scenery.interval == nil)
        scenery.show(changed(playing("two")) { $0.isPickerOpen = true }, at: later)
        #expect(scenery.interval != nil)
        #expect(scenery.frame(at: later).pictures[0].seconds != nil)
    }
}
