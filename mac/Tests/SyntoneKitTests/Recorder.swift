import AVFoundation
import Testing

@testable import SyntoneKit

/// An `Output` that no loudspeaker has: its sound is made when a test asks for it, as fast as it
/// can be.
@MainActor final class Recorder {
    let output: Output
    let loudspeakers: TestLoudspeakers
    private let engine = AVAudioEngine()

    init(time: Time = .system) {
        loudspeakers = TestLoudspeakers(engine: engine)
        output = Output(engine: engine, loudspeakers: loudspeakers, time: time)
    }

    /// Whether the audio system asks for sound at all.
    var isRunning: Bool { engine.isRunning }

    /// The next `frames` at the rate of the loudspeakers, left and right. The tracks are read on before
    /// each piece, so that none can be late; not so with `reading: false`.
    func record(_ frames: Int, reading: Bool = true) throws -> (left: [Float], right: [Float]) {
        let format = engine.manualRenderingFormat
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1024)!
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

extension Output {
    /// As the player does it when Play is pressed and the track is there.
    func play() throws {
        press()
        try sound()
    }
}

/// Waits for what comes by itself, however long a busy machine takes.
@MainActor func until(_ isSo: () throws -> Bool) async throws {
    try #require(try await comes(within: .seconds(60), isSo), "it did not come")
}

/// Whether it came in so much time in which a look was possible.
///
/// The suites share the main thread, and the time in which another one held it is nobody's fault. A turn
/// that came late counts as a tenth of a second, so what only needed one more turn gets it.
@MainActor func comes(within patience: Duration, _ isSo: () throws -> Bool) async throws -> Bool {
    let clock = ContinuousClock()
    var (waited, last) = (Duration.zero, clock.now)
    while try !isSo() {
        if waited >= patience { return false }
        try await clock.sleep(for: .milliseconds(5))
        let now = clock.now
        waited += min(now - last, .milliseconds(100))
        last = now
    }
    return true
}

/// Whatever is about to run has run.
@MainActor func settle() async {
    for _ in 0..<100 { await Task.yield() }
}
