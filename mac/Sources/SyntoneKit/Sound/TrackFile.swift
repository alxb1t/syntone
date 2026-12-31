import AVFoundation

/// The audio of a track, read from the disk piece by piece.
final class TrackFile {
    /// What all tracks are, and what is played: 48 kHz, stereo.
    static let format = AVAudioFormat(standardFormatWithSampleRate: Sound.rate, channels: 2)!

    struct OtherFormat: Error {}

    private static let piece: AVAudioFrameCount = 16_384

    private let file: AVAudioFile
    private let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: piece)!

    init(_ url: URL) throws {
        file = try AVAudioFile(forReading: url)
        guard file.processingFormat == Self.format else { throw OtherFormat() }
    }

    /// In frames, as the file says. It may break off before that.
    var length: Int { Int(file.length) }

    /// The next piece begins at this frame, which the track has.
    func go(to frame: Int) { file.framePosition = AVAudioFramePosition(frame) }

    /// What follows on the last piece: at most `frames`, and none at the end. It is there until the
    /// next call.
    func next(_ frames: Int) throws -> AVAudioPCMBuffer {
        buffer.frameLength = 0
        if file.framePosition < file.length {
            try file.read(into: buffer, frameCount: min(Self.piece, AVAudioFrameCount(frames)))
        }
        return buffer
    }
}
