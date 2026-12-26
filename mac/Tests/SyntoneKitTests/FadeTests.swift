import Foundation
import Testing

@testable import SyntoneKit

/// How tracks go over into each other, sample by sample, in recordings.
@MainActor @Suite struct FadeTests {
    let soft = Stage.soft
    let second = 48_000
    let folder: MusicFolder
    let recorder: Recorder
    var output: Output { recorder.output }

    init() throws {
        folder = try MusicFolder()
        recorder = try Recorder()
    }

    // MARK: What is expected

    /// The curve of the web app, by its formula: `Math.sin((Math.PI / 2) * (i / 256))`.
    private func up(_ frame: Int, _ length: Int) -> Double {
        frame < length ? sin(.pi / 2 * Double(frame) / Double(length)) : 1
    }

    private func down(_ frame: Int, _ length: Int) -> Double {
        if frame < 0 { return 1 }
        return frame < length ? cos(.pi / 2 * Double(frame) / Double(length)) : 0
    }

    /// One turn of a track in a recording.
    private struct Part {
        let noise: Noise
        /// Where in the recording it starts.
        let start: Int
        /// Of its sample at this place.
        let gain: (Int) -> Double
    }

    private func sum(_ parts: [Part], frames: Int) -> [Float] {
        var sum = [Double](repeating: 0, count: frames)
        for part in parts {
            for i in max(0, part.start)..<min(frames, part.start + part.noise.left.count) {
                sum[i] += Double(part.noise.left[i - part.start]) * part.gain(i - part.start)
            }
        }
        return sum.map(Float.init)
    }

    /// The first sample that is another one. Nil when all are the same.
    private func firstOther(_ heard: [Float], _ expected: [Float]) -> Int? {
        #expect(heard.count == expected.count)
        return zip(heard, expected).enumerated().dropFirst(soft).first {
            abs($1.0 - $1.1) > 1e-6
        }?.offset
    }

    /// The largest step from one sample to the next.
    private func largestStep(_ samples: some Collection<Float>) -> Float {
        zip(samples, samples.dropFirst()).map { abs($1 - $0) }.max() ?? 0
    }

    // MARK: What plays

    private func voice(
        of noise: Noise, beats: [Double] = [], loudness: Double? = nil
    ) async throws -> Voice {
        let file = folder.url.appending(path: "\(UUID()).flac")
        try noise.write(to: file)
        return try await Voice.open(file, beats: beats, loudness: loudness)
    }

    /// Of as many tracks, each with its own noise.
    private func noises(_ frames: Int...) -> [Noise] {
        frames.enumerated().map { Noise(frames: $1, seed: UInt64($0 + 1)) }
    }

    @Test func aTrackThatEndsFadesOver4SecondsIntoTheNext() async throws {
        let noises = noises(10 * second, 10 * second)
        output.start(try await voice(of: noises[0]))
        output.queue(try await voice(of: noises[1]))
        try output.play()

        let heard = try recorder.record(15 * second).left

        let (fade, from) = (4 * second, 6 * second)
        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - from, fade) },
                Part(noise: noises[1], start: from) { up($0, fade) * down($0 - from, fade) },
            ], frames: 15 * second)
        #expect(firstOther(heard, expected) == nil)
        #expect(output.missed == 0)
    }

    @Test func aTrackThatIsShorterThanItsFadesIsHalfInAndHalfOut() async throws {
        let noises = noises(100_000, 60_000, 200_000)
        output.start(try await voice(of: noises[0]))
        output.queue(try await voice(of: noises[1]))
        try output.play()
        var heard = try recorder.record(70_000).left
        output.queue(try await voice(of: noises[2]))
        heard += try recorder.record(100_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 50_000, 50_000) },
                Part(noise: noises[1], start: 50_000) {
                    up($0, 30_000) * down($0 - 30_000, 30_000)
                },
                Part(noise: noises[2], start: 80_000) { up($0, 30_000) },
            ], frames: 170_000)
        #expect(firstOther(heard, expected) == nil)
    }

    @Test func aPressFadesToTheOtherTrackInASecond() async throws {
        let noises = noises(200_000, 200_000)
        output.start(try await voice(of: noises[0]))
        try output.play()
        var heard = try recorder.record(10_000).left
        output.start(try await voice(of: noises[1]), fade: second)
        heard += try recorder.record(80_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 10_000, second) },
                Part(noise: noises[1], start: 10_000) { up($0, second) },
            ], frames: 90_000)
        #expect(firstOther(heard, expected) == nil)
    }

    /// The first track ends, and the presses come during that fade and during the one of the press.
    @Test func aPressDuringAFadeActsAtOnceFromTheLevelThatIsThere() async throws {
        let noises = noises(300_000, 400_000, 400_000, 400_000)
        output.start(try await voice(of: noises[0]))
        output.queue(try await voice(of: noises[1]))
        try output.play()
        var heard = try recorder.record(200_000).left  // the end began at 150,000
        output.start(try await voice(of: noises[2]), fade: second)
        heard += try recorder.record(20_000).left
        output.start(try await voice(of: noises[3]), fade: second)
        heard += try recorder.record(60_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) {
                    down($0 - 150_000, 150_000) * down($0 - 200_000, second)
                },
                Part(noise: noises[1], start: 150_000) {
                    up($0, 150_000) * down($0 - 50_000, second)
                },
                Part(noise: noises[2], start: 200_000) {
                    up($0, second) * down($0 - 20_000, second)
                },
                Part(noise: noises[3], start: 220_000) { up($0, second) },
            ], frames: 280_000)
        #expect(firstOther(heard, expected) == nil)
    }

    @Test func throughAFadeEachTrackKeepsItsOwnPulseLoudnessAndTime() async throws {
        let noises = noises(300_000, 300_000)
        let beats = [[0.2, 0.71, 1.9, 4.4], [0.33, 0.8, 1.21]]
        output.strength = .high
        output.start(try await voice(of: noises[0], beats: beats[0], loudness: -10))
        output.queue(try await voice(of: noises[1], beats: beats[1], loudness: -40))
        try output.play()

        let heard = try recorder.record(300_000).left

        func pulsing(_ beats: [Double]) -> [Double] {
            var pulse = Pulse(beats: beats)
            return (0..<300_000).map {
                pulse.gain(at: Double($0) / Sound.rate, depth: PulseStrength.high.depth)
            }
        }
        let pulses = beats.map(pulsing)
        let gains = [pow(10, -6.0 / 20), pow(10, 12.0 / 20)]
        let expected = sum(
            [
                Part(noise: noises[0], start: 0) {
                    gains[0] * pulses[0][$0] * down($0 - 150_000, 150_000)
                },
                Part(noise: noises[1], start: 150_000) {
                    gains[1] * pulses[1][$0] * up($0, 150_000)
                },
            ], frames: 300_000)
        #expect(firstOther(heard, expected) == nil)
    }

    @Test func pausedInTheMiddleOfAFadeItStandsStillAndGoesOnFromThere() async throws {
        let noises = noises(200_000, 200_000)
        output.start(try await voice(of: noises[0]))
        try output.play()
        _ = try recorder.record(10_000)
        output.start(try await voice(of: noises[1]), fade: second)
        _ = try recorder.record(20_000)

        output.pause()
        let paused = try recorder.record(30_000).left
        try output.play()
        let after = try recorder.record(60_000).left

        #expect(paused[soft...].allSatisfy { $0 == 0 })
        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 10_000, second) },
                Part(noise: noises[1], start: 10_000) { up($0, second) },
            ], frames: 100_000)
        let from = 30_000 + soft  // it went out, and stands there
        #expect(firstOther(after, Array(expected[from..<(from + 60_000)])) == nil)
    }

    /// It was not read in time. Then it takes a second, as after a press.
    @Test func aNextTrackThatComesDuringTheFadeAtTheEndStartsThen() async throws {
        let noises = noises(200_000, 200_000)
        output.start(try await voice(of: noises[0]))
        try output.play()
        var heard = try recorder.record(120_000).left
        output.queue(try await voice(of: noises[1]), late: second)
        heard += try recorder.record(100_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 100_000, 100_000) },
                Part(noise: noises[1], start: 120_000) {
                    up($0, second) * down($0 - 100_000, 100_000)
                },
            ], frames: 220_000)
        #expect(firstOther(heard, expected) == nil)
    }

    /// Out of silence a track starts quickly, only so that it does not click.
    @Test func aNextTrackThatComesAfterTheEndStartsThenAndSoftly() async throws {
        let noises = noises(20_000, 200_000)
        output.start(try await voice(of: noises[0]))
        try output.play()
        var heard = try recorder.record(30_000).left
        output.queue(try await voice(of: noises[1]), late: second)
        heard += try recorder.record(10_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 10_000, 10_000) },
                Part(noise: noises[1], start: 30_000) { up($0, soft) },
            ], frames: 40_000)
        #expect(firstOther(heard, expected) == nil)
    }

    @Test func aTrackThatWaitsCanBeTakenBackUntilItStarts() async throws {
        let noises = noises(100_000, 100_000, 100_000)
        let (next, other) = (try await voice(of: noises[1]), try await voice(of: noises[2]))
        output.start(try await voice(of: noises[0]))
        output.queue(next)
        try output.play()
        var heard = try recorder.record(10_000).left
        #expect(output.takeBack(next))
        output.queue(other)
        heard += try recorder.record(50_000).left
        #expect(other.hasStarted)
        #expect(!output.takeBack(other))

        #expect(!next.hasStarted)
        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 50_000, 50_000) },
                Part(noise: noises[2], start: 50_000) { up($0, 50_000) },
            ], frames: 60_000)
        #expect(firstOther(heard, expected) == nil)
    }

    /// As a press does with the track that waits already.
    @Test func aTrackThatIsTakenBackCanStartAtOnce() async throws {
        let noises = noises(200_000, 200_000)
        let next = try await voice(of: noises[1])
        output.start(try await voice(of: noises[0]))
        output.queue(next)
        try output.play()
        var heard = try recorder.record(10_000).left
        #expect(output.takeBack(next))
        output.start(next, fade: second)
        heard += try recorder.record(60_000).left

        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - 10_000, second) },
                Part(noise: noises[1], start: 10_000) { up($0, second) },
            ], frames: 70_000)
        #expect(firstOther(heard, expected) == nil)
    }

    /// As a press of Next does while it is paused, or in the 20 ms in which it goes out.
    @Test(arguments: [500, 2_000])
    func whatWasPausedAndEmptiedIsNotHeardWithTheNextTrack(after frames: Int) async throws {
        let away = try await voice(of: Noise(frames: 200_000))
        output.start(away)
        try output.play()
        _ = try recorder.record(10_000)
        output.pause()
        _ = try recorder.record(frames)
        output.empty()
        _ = try recorder.record(2_000)

        output.start(try await voice(of: Noise(frames: 200_000, level: 0)), fade: second)
        try output.play()

        #expect(try recorder.record(5_000).left.allSatisfy { $0 == 0 })
        #expect(away.isOver)
    }

    @Test func emptiedOnItsWayOutItDoesNotClick() async throws {
        output.start(try await voice(of: Noise(frames: 200_000, level: 0.1)))
        try output.play()
        _ = try recorder.record(10_000)
        output.pause()
        var heard = try recorder.record(500).left
        output.empty()
        output.start(try await voice(of: Noise(frames: 200_000, level: 0.1)), fade: second)
        try output.play()
        heard += try recorder.record(5_000).left

        #expect(largestStep(heard) < 0.000_5)
        #expect(heard.suffix(100).allSatisfy { abs($0 - 0.1) < 1e-6 })
    }

    @Test func allCanFadeOutAndThenTheLoudspeakersRest() async throws {
        let noise = Noise(frames: 200_000)
        output.start(try await voice(of: noise))
        output.queue(try await voice(of: noise))
        try output.play()
        var heard = try recorder.record(10_000).left
        output.stop(fade: second)
        heard += try recorder.record(60_000).left

        let expected = sum(
            [Part(noise: noise, start: 0) { down($0 - 10_000, second) }], frames: 70_000)
        #expect(firstOther(heard, expected) == nil)
        #expect(!output.isBusy)
        try await until {
            _ = try recorder.record(soft)
            return !recorder.isRunning
        }
    }

    // MARK: Quick presses

    /// Presses so many times, with so many frames between. Gives all that was heard, and the tracks.
    private func press(_ times: Int, every frames: Int) async throws -> ([Float], [Voice]) {
        output.start(try await voice(of: Noise(frames: 200_000, level: 0.1)))
        try output.play()
        _ = try recorder.record(10_000)
        var (heard, voices) = ([Float](), [Voice]())
        for _ in 0..<times {
            let voice = try await voice(of: Noise(frames: 200_000, level: 0.1))
            output.start(voice, fade: second)
            heard += try recorder.record(frames).left
            voices.append(voice)
        }
        return (heard, voices)
    }

    /// No press is lost, none waits and none leaves a track behind.
    @Test func ofTwentyPressesInASecondEachIsHeardAtOnceAndNoneClicks() async throws {
        let (heard, voices) = try await press(20, every: second / 20)

        for (i, voice) in voices.enumerated() {
            #expect(voice.played >= second / 20, "press \(i)")
        }
        #expect(voices[19].played == second / 20)
        // The tracks stand still, so each step is one of the fades. A click would be 0.01 and more.
        let all = heard + (try recorder.record(second).left)
        #expect(largestStep(all) < 0.000_5)

        #expect(voices[..<19].allSatisfy { $0.isOver })
        #expect(!voices[19].isOver)
        #expect(try recorder.record(100).left.allSatisfy { abs($0 - 0.1) < 1e-6 })
        #expect(output.missed == 0)
    }

    /// Quicker than any place can be free again. The last one counts, and comes within 20 ms.
    @Test func moreQuickPressesThanThereArePlacesDoNotClickAndTheLastOnePlays() async throws {
        let (heard, voices) = try await press(60, every: 100)
        let after = try recorder.record(soft).left
        #expect(voices[59].hasStarted)

        let all = heard + after + (try recorder.record(second).left)
        #expect(largestStep(all) < 0.000_8)
        #expect(voices[..<59].allSatisfy { $0.isOver })
        #expect(try recorder.record(100).left.allSatisfy { abs($0 - 0.1) < 1e-6 })
    }

    @Test func ofPressesBetweenTwoSoundsOnlyTheLastIsHeard() async throws {
        let (_, voices) = try await press(20, every: 0)
        #expect(voices[..<19].allSatisfy { $0.isOver })
        _ = try recorder.record(2 * second)

        #expect(voices[..<19].allSatisfy { $0.played == 0 })
        #expect(voices[19].played == 2 * second)
    }

    // MARK: What is counted

    @Test func itCountsWhatSoundsAFadeOnceAndNoPause() async throws {
        output.start(try await voice(of: Noise(frames: 100_000)))
        output.queue(try await voice(of: Noise(frames: 100_000)))
        #expect(output.sounded == 0)
        try output.play()
        _ = try recorder.record(60_000)
        #expect(output.sounded == 60_000)

        output.pause()
        _ = try recorder.record(30_000)
        #expect(output.sounded == 60_000 + soft)
        try output.play()
        _ = try recorder.record(200_000)
        #expect(output.sounded == 150_000)
    }

    // MARK: Broken files

    /// The first part of a file is all there is of it.
    private func cut(_ noise: Noise, to share: Double) throws -> URL {
        let file = folder.url.appending(path: "\(UUID()).flac")
        try noise.write(to: file)
        let data = try Data(contentsOf: file)
        try data.prefix(Int(Double(data.count) * share)).write(to: file)
        return file
    }

    @Test func aFileThatBreaksOffFadesWhereItsSoundEnds() async throws {
        let noises = noises(600_000, 200_000)
        let broken = try await Voice.open(try cut(noises[0], to: 0.7))
        output.start(broken)
        output.queue(try await voice(of: noises[1]))
        try output.play()
        let heard = try recorder.record(500_000).left

        let end = broken.read
        #expect((300_000..<600_000).contains(end))
        let from = end - 4 * second
        let expected = sum(
            [
                Part(noise: noises[0], start: 0) { down($0 - from, 4 * second) },
                Part(noise: noises[1], start: from) {
                    up($0, 100_000) * down($0 - 100_000, 100_000)
                },
            ], frames: 500_000)
        #expect(firstOther(heard, expected) == nil)
    }

    @Test func aFileWithoutAnySoundIsRefused() async throws {
        let head = try cut(Noise(frames: 100_000), to: 0.001)
        await #expect(throws: (any Error).self) { try await Voice.open(head) }
        let empty = folder.url.appending(path: "empty.flac")
        try Noise(frames: 0).write(to: empty)
        await #expect(throws: (any Error).self) { try await Voice.open(empty) }
    }
}
