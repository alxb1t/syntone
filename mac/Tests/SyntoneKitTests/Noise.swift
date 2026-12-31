import AVFoundation

@testable import SyntoneKit

/// Sound of which no two moments are alike, so that a sample tells where in the file it is from.
/// Each is one that 24 bits hold.
struct Noise {
    let left: [Float]
    let right: [Float]

    /// With `isLoud` no sample is near 0, so that `gains` can divide by it.
    init(frames: Int, seed: UInt64 = 1, isLoud: Bool = false) {
        var state = seed
        func next() -> Float {
            state = state &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
            let sample = Int32(truncatingIfNeeded: state >> 32) >> 8
            let half: Int32 = 1 << 22
            return Float(isLoud ? (sample < 0 ? -1 : 1) * (sample & (half - 1) | half) : sample)
                / Float(1 << 23)
        }
        var (left, right) = ([Float](), [Float]())
        for _ in 0..<frames {
            left.append(next())
            right.append(next())
        }
        (self.left, self.right) = (left, right)
    }

    /// A sound that stands still at this level, so that all that moves is what the player does to it.
    init(frames: Int, level: Float, right: Float? = nil) {
        left = [Float](repeating: level, count: frames)
        self.right = [Float](repeating: right ?? level, count: frames)
    }

    /// This one, and then the other.
    static func + (one: Noise, next: Noise) -> Noise {
        Noise(left: one.left + next.left, right: one.right + next.right)
    }

    private init(left: [Float], right: [Float]) {
        (self.left, self.right) = (left, right)
    }

    /// A tone of so many waves a second.
    init(frames: Int, waves: Double) {
        left = (0..<frames).map { Float(0.5 * sin(2 * .pi * waves * Double($0) / 48_000)) }
        right = left
    }

    /// As the tracks are: FLAC, 24 bit; 48 kHz and stereo if not said otherwise.
    func write(to file: URL, rate: Double = 48_000, channels: UInt32 = 2) throws {
        try FileManager.default.createDirectory(
            at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatFLAC, AVSampleRateKey: rate, AVNumberOfChannelsKey: channels,
            AVEncoderBitDepthHintKey: 24,
        ]
        let audio = try AVAudioFile(forWriting: file, settings: settings)
        defer { audio.close() }
        let count = AVAudioFrameCount(left.count)
        let buffer = AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: count)!
        buffer.frameLength = count
        for (channel, samples) in [left, right].prefix(Int(channels)).enumerated() {
            buffer.floatChannelData![channel].update(from: samples, count: samples.count)
        }
        try audio.write(from: buffer)
    }
}

extension Collection<Float> {
    /// What the samples of a file were multiplied by on their way here.
    func gains(over file: some Collection<Float>) -> [Double] {
        zip(self, file).map { Double($0) / Double($1) }
    }

    /// From one sample to the next.
    var largestStep: Float { zip(self, dropFirst()).map { abs($1 - $0) }.max() ?? 0 }
}
