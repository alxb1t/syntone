import Foundation
import Testing

@testable import SyntoneKit

/// The way of a track from the disk to the loudspeaker, sample by sample.
@MainActor @Suite struct OutputTests {
    /// The sound comes in and goes out over so many frames, so that it does not click.
    let soft = Stage.soft
    let folder: MusicFolder
    let recorder: Recorder

    init() throws {
        folder = try MusicFolder()
        recorder = Recorder()
    }

    private func voice(
        of noise: Noise, _ name: String = "a.flac", loudness: Double? = nil
    ) async throws -> Voice {
        let file = folder.url.appending(path: name)
        try noise.write(to: file)
        return try await Voice.open(file, loudness: loudness)
    }

    private func comingIn(_ samples: some Collection<Float>) -> [Float] {
        zip(samples, 1...).map { $0 * (Float($1) / Float(soft)) }
    }

    private func goingOut(_ samples: some Collection<Float>) -> [Float] {
        zip(samples, 1...).map { $0 * (Float(soft - $1) / Float(soft)) }
    }

    @Test func aTrackIsHeardSampleBySampleAsItsFileHoldsIt() async throws {
        let noise = Noise(frames: 100_000)
        recorder.output.start(try await voice(of: noise))
        try recorder.output.play()

        let (left, right) = try recorder.record(110_000)

        #expect(Array(left[..<soft]) == comingIn(noise.left[..<soft]))
        // The second half of so short a track is its fade.
        #expect(left[soft..<50_000] == noise.left[soft..<50_000])
        #expect(right[soft..<50_000] == noise.right[soft..<50_000])
        #expect(left[100_000...].allSatisfy { $0 == 0 })
        #expect(recorder.output.missed == 0)
    }

    @Test func aTrackIsReadWhileItPlaysAndNeverWhole() async throws {
        let frames = 4 * Sound.capacity
        let noise = Noise(frames: frames)
        let voice = try await voice(of: noise)
        recorder.output.start(voice)
        #expect(voice.read <= Sound.capacity)
        try recorder.output.play()

        var left = try recorder.record(soft).left
        while left.count < frames {
            left += try recorder.record(min(20_000, frames - left.count)).left
            #expect(voice.read - voice.played <= Sound.capacity)
        }

        let end = frames - Fades.atEnd
        #expect(left[soft..<end] == noise.left[soft..<end])
        #expect(recorder.output.missed == 0)
    }

    @Test func pauseAndPlayGoOnAtTheSameSample() async throws {
        let noise = Noise(frames: 100_000).left
        recorder.output.start(try await voice(of: Noise(frames: 100_000)))
        try recorder.output.play()
        _ = try recorder.record(10_000)

        recorder.output.pause()
        let paused = try recorder.record(5_000).left
        try recorder.output.play()
        let after = try recorder.record(5_000).left

        let stop = 10_000 + soft
        #expect(Array(paused[..<soft]) == goingOut(noise[10_000..<stop]))
        #expect(paused[soft...].allSatisfy { $0 == 0 })
        #expect(Array(after[..<soft]) == comingIn(noise[stop..<stop + soft]))
        #expect(after[soft...].elementsEqual(noise[(stop + soft)..<(stop + 5_000)]))
    }

    @Test func playDuringTheWayOutTurnsAroundWithoutAJump() async throws {
        let noise = Noise(frames: 100_000)
        recorder.output.start(try await voice(of: noise))
        try recorder.output.play()
        _ = try recorder.record(10_000)

        recorder.output.pause()
        _ = try recorder.record(100)
        try recorder.output.play()
        let after = try recorder.record(200).left

        let gains = zip(after, noise.left[10_100...]).map { $0 / $1 }
        let expected = (1...200).map { min(1, Float(soft - 100 + $0) / Float(soft)) }
        #expect(zip(gains, expected).allSatisfy { abs($0 - $1) < 0.0001 })
    }

    @Test func pausedLongEnoughToBeSilentItLetsTheLoudspeakersRest() async throws {
        recorder.output.start(try await voice(of: Noise(frames: 100_000)))
        try recorder.output.play()
        _ = try recorder.record(10_000)

        recorder.output.pause()
        #expect(recorder.isRunning)
        _ = try recorder.record(soft)
        try await until { !recorder.isRunning }

        try recorder.output.play()
        #expect(recorder.isRunning)
    }

    @Test func aVoiceIsLetGoOfOnceItIsOver() async throws {
        let noise = Noise(frames: 5_000)
        weak var gone: Voice?
        do {
            let voice = try await voice(of: noise)
            gone = voice
            recorder.output.start(voice)
        }
        try recorder.output.play()
        _ = try recorder.record(4_000)
        #expect(gone != nil)

        _ = try recorder.record(4_000)

        try await until { gone == nil }
    }

    @Test func itReadsOnByItself() async throws {
        let noise = Noise(frames: 3 * Sound.capacity)
        let voice = try await voice(of: noise)
        recorder.output.start(voice)
        try recorder.output.play()

        let first = try recorder.record(100_000, reading: false).left
        try await until { voice.read == Sound.capacity + 100_000 }
        let second = try recorder.record(Sound.capacity, reading: false).left

        #expect((first + second)[soft...].elementsEqual(noise.left[soft..<voice.played]))
        #expect(recorder.output.missed == 0)
    }

    @Test func aDiskThatIsLateMakesAHoleThatIsCountedAndSkipsNothing() async throws {
        // Without an output, as that reads on by itself.
        let noise = Noise(frames: 3 * Sound.capacity)
        let voice = try await voice(of: noise)
        let stage = Stage()
        stage.start(voice)
        stage.isOn = true
        let frames = Sound.capacity + 1_000
        var (left, right) = (
            [Float](repeating: 9, count: frames), [Float](repeating: 9, count: frames)
        )

        stage.render(&left, &right, frames)
        #expect(left[Sound.capacity...].allSatisfy { $0 == 0 })
        #expect(stage.missed == 1_000)
        #expect(stage.unfilled == 1_000)

        stage.feed()
        stage.render(&left, &right, 5_000)
        #expect(left[..<5_000] == noise.left[Sound.capacity..<Sound.capacity + 5_000])
        #expect(stage.missed == 1_000)
        #expect(stage.unfilled == 1_000)
    }

    @Test func theSilenceWhileNoTrackIsThereIsCountedAndThatOfAPauseIsNot() async throws {
        recorder.output.start(try await voice(of: Noise(frames: 10_000)))
        try recorder.output.play()
        _ = try recorder.record(10_500)
        #expect(recorder.output.unfilled == 500)

        recorder.output.start(try await voice(of: Noise(frames: 10_000), "b.flac"))
        _ = try recorder.record(5_000)
        recorder.output.pause()
        _ = try recorder.record(5_000)
        #expect(recorder.output.unfilled == 500)
        #expect(recorder.output.missed == 0)
    }

    @Test func whatIsNoTrackIsRefused() async throws {
        let (text, slow, mono) = ("text.flac", "slow.flac", "mono.flac")
        let noise = Noise(frames: 5_000)
        try Data("no audio".utf8).write(to: folder.url.appending(path: text))
        try noise.write(to: folder.url.appending(path: slow), rate: 44_100)
        try noise.write(to: folder.url.appending(path: mono), channels: 1)

        for name in ["nowhere.flac", text, slow, mono] {
            await #expect(throws: (any Error).self, "\(name)") {
                try await Voice.open(folder.url.appending(path: name))
            }
        }
    }

    /// What the samples were multiplied by, on their way from the file.
    private func gains(_ recording: some Collection<Float>, _ file: some Collection<Float>)
        -> [Double]
    {
        zip(recording, file).map { Double($0) / Double($1) }
    }

    /// The cases of the web app: `web/src/player/loudness.test.ts`.
    @Test(
        arguments: [
            (-10, -6),  // a loud track is turned down to -16 LUFS
            (-16, 0),
            (-25, 9),  // a quiet one is turned up,
            (-40, 12),  // but by no more than 12 dB
            (nil, 0),  // one of which it is not known stays
        ] as [(Double?, Double)])
    func allTracksAreAboutAsLoud(loudness: Double?, decibels: Double) async throws {
        let noise = Noise(frames: 10_000, isLoud: true)
        recorder.output.start(try await voice(of: noise, loudness: loudness))
        try recorder.output.play()

        let (left, right) = try recorder.record(5_000)

        for (heard, file) in [(left, noise.left), (right, noise.right)] {
            let gains = gains(heard[soft...], file[soft...])
            #expect(gains.allSatisfy { abs(20 * log10($0) - decibels) < 0.000_01 })
        }
    }

    @Test(arguments: [(100, 1), (62, 0.3844), (50, 0.25), (0, 0)] as [(Double, Double)])
    func theVolumeIsSquaredAsOnTheWeb(volume: Double, gain: Double) async throws {
        let noise = Noise(frames: 10_000, isLoud: true)
        recorder.output.start(try await voice(of: noise))
        recorder.output.volume = volume
        try recorder.output.play()

        let left = try recorder.record(5_000).left

        // From the first sample on: nothing was heard that could click.
        let expected = (0..<5_000).map { gain * min(1, Double($0 + 1) / Double(soft)) }
        #expect(zip(gains(left, noise.left), expected).allSatisfy { abs($0 - $1) < 1e-6 })
    }

    /// With the time constant of the web app: 10 ms.
    @Test func aChangeOfVolumeIsHeardAtOnceAndDoesNotClick() async throws {
        let noise = Noise(frames: 40_000, isLoud: true)
        recorder.output.start(try await voice(of: noise))
        try recorder.output.play()
        _ = try recorder.record(5_000)

        recorder.output.volume = 50
        let left = try recorder.record(10_000).left

        let expected = (1...10_000).map { 0.25 + 0.75 * exp(-Double($0) / 480) }
        #expect(
            zip(gains(left, noise.left[5_000...]), expected).allSatisfy { abs($0 - $1) < 1e-6 })
    }
}
