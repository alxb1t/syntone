import AVFoundation
import Testing

@testable import SyntoneKit

/// An `Output` that no loudspeaker has: its sound is made when a test asks for it, as fast as it
/// can be.
@MainActor final class Recorder {
    let output: Output
    private let engine = AVAudioEngine()
    private let buffer: AVAudioPCMBuffer

    init() throws {
        try engine.enableManualRenderingMode(
            .offline, format: TrackFile.format, maximumFrameCount: 1024)
        buffer = AVAudioPCMBuffer(pcmFormat: TrackFile.format, frameCapacity: 1024)!
        output = Output(engine: engine)
    }

    /// Whether the audio system asks for sound at all.
    var isRunning: Bool { engine.isRunning }

    /// The next `frames`, left and right. The tracks are read on before each piece, so that none can
    /// be late; not so with `reading: false`.
    func record(_ frames: Int, reading: Bool = true) throws -> (left: [Float], right: [Float]) {
        var (left, right) = ([Float](), [Float]())
        while left.count < frames {
            let count = min(1024, frames - left.count)
            guard engine.isRunning else {
                left += [Float](repeating: 0, count: count)
                right += [Float](repeating: 0, count: count)
                continue
            }
            if reading { output.feed() }
            let status = try engine.renderOffline(AVAudioFrameCount(count), to: buffer)
            try #require(status == .success)
            left += UnsafeBufferPointer(start: buffer.floatChannelData![0], count: count)
            right += UnsafeBufferPointer(start: buffer.floatChannelData![1], count: count)
        }
        return (left, right)
    }
}

/// Waits for what comes by itself, however long a busy machine takes.
@MainActor func until(_ isSo: () throws -> Bool) async throws {
    let clock = ContinuousClock()
    let end = clock.now + .seconds(60)
    while try !isSo() {
        try #require(clock.now < end, "it did not come")
        try await clock.sleep(for: .milliseconds(5))
    }
}
