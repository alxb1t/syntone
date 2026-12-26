import Foundation
import Testing

@testable import SyntoneKit

/// The headphones are unplugged, others are chosen, the rate changes: what then is heard, and where.
///
/// `right` of the noise in these tests is not looked at: it goes the same way as `left`.
@MainActor @Suite struct LoudspeakersTests {
    let soft = Stage.soft
    let folder: MusicFolder
    let recorder: Recorder
    let time = TestTime()
    let noise = Noise(frames: 200_000, isLoud: true)
    var loudspeakers: TestLoudspeakers { recorder.loudspeakers }
    var output: Output { recorder.output }

    init() throws {
        folder = try MusicFolder()
        recorder = Recorder(time: time.time)
    }

    /// The noise plays there, and so many frames of it were heard.
    private func play(on loudspeaker: Loudspeaker, for frames: Int = 10_000) async throws -> Voice {
        let file = folder.url.appending(path: "a.flac")
        try noise.write(to: file)
        let voice = try await Voice.open(file)
        loudspeakers.chosen = loudspeaker
        output.start(voice)
        try output.play()
        let heard = try recorder.record(frames).left
        #expect(heard[soft...].elementsEqual(noise.left[soft..<frames]))
        return voice
    }

    /// Whether these are the samples of the file from this place on, after the soft way in.
    private func goesOn(_ heard: [Float], from place: Int) -> Bool {
        let gains = zip(heard, noise.left[place...]).map { $0 / $1 }
        let expected = (1...heard.count).map { min(1, Float($0) / Float(soft)) }
        return zip(gains, expected).allSatisfy { abs($0 - $1) < 0.0001 }
    }

    // MARK: They are gone

    @Test func whenTheHeadphonesAreUnpluggedNotOneSampleIsHeardOfAnyOtherLoudspeakers() async throws
    {
        let voice = try await play(on: TestLoudspeakers.headphones)
        var isTold = false
        output.onGone = { isTold = true }

        loudspeakers.unplug(TestLoudspeakers.headphones)

        #expect(isTold)
        // Before anything else could run: the audio thread does not wait for it.
        #expect(try recorder.record(5_000).left.allSatisfy { $0 == 0 })
        try await until { !recorder.isRunning }
        #expect(loudspeakers.connected == [TestLoudspeakers.headphones])
        #expect(voice.played == 10_000)

        try output.play()
        #expect(loudspeakers.connected.last == TestLoudspeakers.ofTheMac)
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000))
    }

    /// Whatever the Mac tells after that.
    @Test func itStaysPausedAfterTheHeadphonesAreGoneAndHaveComeBack() async throws {
        let voice = try await play(on: TestLoudspeakers.headphones)
        loudspeakers.unplug(TestLoudspeakers.headphones)
        try await until { !recorder.isRunning }

        loudspeakers.choose(TestLoudspeakers.others)
        loudspeakers.changeRate(to: 44_100)
        for _ in 0..<100 { await Task.yield() }

        #expect(!recorder.isRunning)
        #expect(voice.played == 10_000)
    }

    /// The Mac may choose its own loudspeakers first, and tell only then that the headphones are gone.
    @Test func theLoudspeakersThatTakeTheirPlaceWaitUntilItIsKnownWhetherTheyAreGone() async throws
    {
        let voice = try await play(on: TestLoudspeakers.headphones)
        var isTold = false
        output.onGone = { isTold = true }

        loudspeakers.choose(TestLoudspeakers.ofTheMac)
        _ = try recorder.record(soft)
        try await until { time.isAwaited(within: Output.doubt) }
        #expect(!recorder.isRunning)
        loudspeakers.unplug(TestLoudspeakers.headphones)
        try await until { isTold || time.isAwaited(within: Output.doubt) }
        time.pass(Output.doubt)
        try await until { isTold }

        #expect(!recorder.isRunning)
        #expect(loudspeakers.connected == [TestLoudspeakers.headphones])
        #expect(voice.played == 10_000 + soft)
    }

    // MARK: Others are chosen

    @Test func whenHeadphonesAreChosenItPlaysOnThereAndLosesNoSample() async throws {
        _ = try await play(on: TestLoudspeakers.ofTheMac)

        loudspeakers.choose(TestLoudspeakers.headphones)
        let out = try recorder.record(soft).left
        try await until { loudspeakers.connected.last == TestLoudspeakers.headphones }
        let after = try recorder.record(5_000).left

        // It has gone out softly on the ones before.
        let gains = zip(out, noise.left[10_000...]).map { $0 / $1 }
        let expected = (1...soft).map { Float(soft - $0) / Float(soft) }
        #expect(zip(gains, expected).allSatisfy { abs($0 - $1) < 0.0001 })
        #expect(goesOn(after, from: 10_000 + soft))
        #expect(output.missed == 0)
    }

    @Test func whenOthersAreChosenInPlaceOfHeadphonesThatStayItPlaysOnAfterAMoment() async throws {
        _ = try await play(on: TestLoudspeakers.headphones)

        loudspeakers.choose(TestLoudspeakers.ofTheMac)
        _ = try recorder.record(soft)
        try await until { time.isAwaited(within: Output.doubt) }
        time.pass(Output.doubt)
        try await until { recorder.isRunning }

        #expect(loudspeakers.connected.last == TestLoudspeakers.ofTheMac)
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000 + soft))
    }

    @Test func pausedItStaysPausedWhenOthersAreChosenAndGoesOnThereAtTheNextPress() async throws {
        _ = try await play(on: TestLoudspeakers.headphones)
        output.pause()
        _ = try recorder.record(soft)
        try await until { !recorder.isRunning }

        loudspeakers.choose(TestLoudspeakers.ofTheMac)
        for _ in 0..<100 { await Task.yield() }
        #expect(!recorder.isRunning)

        try output.play()
        #expect(loudspeakers.connected.last == TestLoudspeakers.ofTheMac)
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000 + soft))
    }

    /// The presses are while it is not known yet whether the headphones are gone.
    @Test func onTheWayToOthersPauseCountsAndPlayDoesNotHurryIt() async throws {
        let voice = try await play(on: TestLoudspeakers.headphones)
        loudspeakers.choose(TestLoudspeakers.ofTheMac)
        _ = try recorder.record(soft)
        try await until { time.isAwaited(within: Output.doubt) }

        try output.play()
        for _ in 0..<100 { await Task.yield() }
        #expect(!recorder.isRunning)
        output.pause()
        time.pass(Output.doubt)
        for _ in 0..<100 { await Task.yield() }
        #expect(!recorder.isRunning)
        #expect(voice.played == 10_000 + soft)

        try output.play()
        #expect(loudspeakers.connected.last == TestLoudspeakers.ofTheMac)
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000 + soft))
    }

    @Test func loudspeakersThatAreNotReadyYetAreTriedAgain() async throws {
        _ = try await play(on: TestLoudspeakers.ofTheMac)
        loudspeakers.failures = 3

        loudspeakers.choose(TestLoudspeakers.headphones)
        _ = try recorder.record(soft)
        try await until {
            time.pass(.milliseconds(250))
            return loudspeakers.connected.last == TestLoudspeakers.headphones
        }

        #expect(goesOn(try recorder.record(5_000).left, from: 10_000 + soft))
    }

    @Test(arguments: [true, false])
    func whenItCanPlayToNoneItPauses(isThereOne: Bool) async throws {
        _ = try await play(on: TestLoudspeakers.ofTheMac)
        var isTold = false
        output.onGone = { isTold = true }

        loudspeakers.failures = isThereOne ? .max : 0
        loudspeakers.chosen = isThereOne ? TestLoudspeakers.headphones : nil
        loudspeakers.onChange()
        _ = try recorder.record(soft)
        try await until {
            time.pass(.milliseconds(250))
            return isTold
        }

        try await until { !recorder.isRunning }
        #expect(throws: (any Error).self) { try output.play() }
        loudspeakers.failures = 0
        loudspeakers.chosen = TestLoudspeakers.ofTheMac
        try output.play()
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000 + soft))
    }

    // MARK: Another rate

    /// The engine has stopped before it is told, so there was no soft way out. All that it had asked for
    /// was recorded here, so nothing is lost.
    @Test func whenTheEngineStopsByItselfItGoesOnAtTheNextSample() async throws {
        _ = try await play(on: TestLoudspeakers.headphones)

        loudspeakers.changeRate(to: 48_000)
        #expect(!recorder.isRunning)
        try await until { recorder.isRunning }

        #expect(goesOn(try recorder.record(5_000).left, from: 10_000))
    }

    /// 1,000 waves a second, whatever the rate: the place in the track is the one of a sample that is
    /// next, and the pitch stays.
    @Test(arguments: [44_100, 96_000, 16_000] as [Double])
    func atAnotherRateItKeepsItsPlaceAndItsPitch(rate: Double) async throws {
        let file = folder.url.appending(path: "tone.flac")
        try Noise(frames: 200_000, waves: 1_000).write(to: file)
        let voice = try await Voice.open(file)
        output.start(voice)
        try output.play()
        _ = try recorder.record(10_000)

        loudspeakers.changeRate(to: rate)
        try await until { recorder.isRunning }
        #expect(voice.played == 10_000)
        let heard = try recorder.record(Int(rate)).left

        // So much of what was heard is this very tone. Of one that is 1 Hz off it would be next to none.
        let after = Int(rate / 10)
        let (sum, count) = (heard.enumerated().dropFirst(after), Double(heard.count - after))
        let turn = 2 * .pi * 1_000 / rate
        let sine = sum.reduce(0) { $0 + Double($1.element) * sin(turn * Double($1.offset)) }
        let cosine = sum.reduce(0) { $0 + Double($1.element) * cos(turn * Double($1.offset)) }
        #expect(abs(2 / count * (sine * sine + cosine * cosine).squareRoot() - 0.5) < 0.001)
        // It has asked for a little more than was heard, which waits in the converter.
        #expect((58_000...58_600).contains(voice.played))
    }

    @Test func pausedItStaysPausedAtAnotherRate() async throws {
        let voice = try await play(on: TestLoudspeakers.ofTheMac)
        output.pause()
        _ = try recorder.record(soft)
        try await until { !recorder.isRunning }

        loudspeakers.changeRate(to: 44_100)
        for _ in 0..<100 { await Task.yield() }

        #expect(!recorder.isRunning)
        #expect(voice.played == 10_000 + soft)
        try output.play()
        #expect(recorder.isRunning)
    }

    @Test func pausedJustAfterTheEngineHasStoppedByItselfNothingIsReadOrAskedForAnyMore()
        async throws
    {
        let voice = try await play(on: TestLoudspeakers.ofTheMac)
        var calls = 0
        loudspeakers.changeRate(to: 48_000)
        output.pause()
        output.onProgress = { calls += 1 }

        // It would be 4 times a second, for good.
        var before = -1
        let clock = ContinuousClock()
        let end = clock.now + .seconds(60)
        while calls != before {
            try #require(clock.now < end, "it reads on")
            before = calls
            try await clock.sleep(for: .milliseconds(600))
        }
        #expect(!recorder.isRunning)

        try output.play()
        #expect(voice.played == 10_000)
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000))
    }

    // MARK: The Mac sleeps

    @Test func pausedAtOnceItIsSilentWhenThatReturns() async throws {
        let voice = try await play(on: TestLoudspeakers.ofTheMac)

        output.pauseAtOnce()

        #expect(!recorder.isRunning)
        loudspeakers.choose(TestLoudspeakers.headphones)
        loudspeakers.changeRate(to: 48_000)
        for _ in 0..<100 { await Task.yield() }
        #expect(!recorder.isRunning)
        #expect(voice.played == 10_000)
        try output.play()
        #expect(goesOn(try recorder.record(5_000).left, from: 10_000))
    }
}
