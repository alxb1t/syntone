import Foundation
import Testing

@testable import SyntoneKit

/// The rule of `docs/pulse.md`, by the numbers beside it.
@Suite struct PulseTests {
    @Test func eachStrengthHasTheDepthOfThePage() {
        let depths = PulseStrength.allCases.map { ($0.rawValue, $0.depth) }

        #expect(Dictionary(uniqueKeysWithValues: depths) == PulseVector.page.strengths)
        #expect(depths.map(\.0) == ["Off", "Low", "Medium", "High"])
    }

    @Test(arguments: PulseVector.page.cases)
    func theGainIsTheOneOfThePage(given: PulseVector.Case) throws {
        for strength in PulseStrength.allCases {
            var pulse = Pulse(beats: given.beats)
            for point in given.points {
                let gain = pulse.gain(at: point.time, depth: strength.depth)
                let expected = try #require(point.gain[strength.rawValue])
                #expect(abs(gain - expected) < 1e-9, "\(strength) at \(point.time)")
            }
        }
    }
}

/// The same rule in what is heard: the gain is read back from a recording, sample by sample.
@MainActor @Suite struct RecordedPulseTests {
    let rate = 48_000.0
    let folder: MusicFolder
    let recorder: Recorder

    init() throws {
        folder = try MusicFolder()
        recorder = try Recorder()
    }

    /// Plays a track with these beats, already at the full sound. Gives what its file holds.
    private func play(beats: [Double], frames: Int) async throws -> [Float] {
        try recorder.output.play()
        _ = try recorder.record(Stage.soft)
        let noise = Noise(frames: frames, isLoud: true)
        let file = folder.url.appending(path: "track.flac")
        try noise.write(to: file)
        #expect(recorder.output.add(try await Voice.open(file, beats: beats)))
        return noise.left
    }

    /// The gain at each sample of a track with these beats, from its start.
    private func gains(beats: [Double], _ strength: PulseStrength, frames: Int) async throws
        -> [Double]
    {
        recorder.output.strength = strength
        let file = try await play(beats: beats, frames: frames)
        return zip(try recorder.record(frames).left, file).map { Double($0) / Double($1) }
    }

    /// The formula of the page, without a thought for speed.
    private func expected(_ beats: [Double], _ time: Double, _ depth: Double) -> Double {
        let (last, next) = (beats.last { $0 <= time }, beats.first { $0 > time })
        var turns = 16 * (time - (last ?? next ?? 0))
        if let last, let next {
            turns =
                max(1, (16 * (next - last) + 0.5).rounded(.down)) * (time - last) / (next - last)
        }
        return 1 - depth * (1 - cos(2 * .pi * turns)) / 2
    }

    @Test(arguments: PulseVector.page.cases, PulseStrength.allCases)
    func aRecordingHasTheGainsOfThePage(
        given: PulseVector.Case, strength: PulseStrength
    ) async throws {
        let last = given.points.map(\.time).max() ?? 0
        let gains = try await gains(
            beats: given.beats, strength, frames: Int((last * rate).rounded(.up)) + 2)

        for point in given.points {
            // A time between two samples has a gain between theirs.
            let place = point.time * rate
            let before = Int(place)
            let gain =
                gains[before] + (gains[before + 1] - gains[before]) * (place - Double(before))
            let expected = try #require(point.gain[strength.rawValue])
            #expect(abs(gain - expected) < 1e-6, "at \(point.time)")
        }
        // A sample is a number of 24 bits: that is all the slack there is.
        let isRight = gains.enumerated().allSatisfy { i, gain in
            abs(gain - expected(given.beats, Double(i) / rate, strength.depth)) < 1
                / Double(1 << 23)
        }
        #expect(isRight, "at each sample")
    }

    /// Where the gain is at its highest between two dips, in seconds.
    private func peaks(_ gains: [Double], middle: Double) -> [Double] {
        var peaks: [Double] = []
        var highest: Int?
        for (i, gain) in gains.enumerated() {
            if gain < middle {
                if let highest { peaks.append(Double(highest) / rate) }
                highest = nil
            } else if gain > highest.map({ gains[$0] }) ?? 0 {
                highest = i
            }
        }
        return peaks
    }

    @Test func thePulsePeaksOnEveryBeatAndKeepsItsSpeed() async throws {
        let beats = [2.013, 2.55, 2.94, 3.612, 3.79, 4.3041, 8.77, 9.2, 9.81, 10.3777, 10.9]
        let gains = try await gains(beats: beats, .high, frames: 12 * 48_000)

        let peaks = peaks(gains, middle: 0.625)

        for beat in beats {
            #expect(peaks.contains { abs($0 - beat) < 0.002 }, "no peak on \(beat)")
        }
        for (one, next) in zip(peaks, peaks.dropFirst()) {
            #expect((12...20).contains(1 / (next - one)), "from \(one) to \(next)")
        }
        // The intro and the end pulse too.
        #expect(try #require(peaks.first) < 1.0 / 12)
        #expect(try #require(peaks.last) > 12 - 1.0 / 12)
        #expect(abs(try #require(gains.max()) - 1) < 1e-6)
        #expect(abs(try #require(gains.min()) - 0.25) < 1e-6)
    }
}
