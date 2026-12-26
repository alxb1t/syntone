import AVFoundation
import Synchronization

/// One turn of a track that sounds, from its start.
///
/// Unchecked: `sound` is a pointer, as the audio thread may touch no object, whose references are
/// counted. It points to one place for as long as the voice lives, and what is there is made for
/// two threads.
final class Voice: @unchecked Sendable {
    let sound: UnsafeMutablePointer<Sound>
    /// Nobody holds it but to read on. The audio thread never does.
    private let file: Mutex<TrackFile>

    /// Its first seconds are read then. Away from the caller, who need not wait for the disk.
    /// `beats` are those of the track, in seconds, and `loudness` is its own, in LUFS.
    @concurrent static func open(
        _ url: URL, beats: [Double] = [], loudness: Double? = nil
    ) async throws -> Voice {
        let voice = Voice(
            try TrackFile(url), Sound(beats: beats, gain: Loudness.gain(for: loudness)))
        voice.readOn()
        return voice
    }

    private init(_ file: sending TrackFile, _ sound: consuming Sound) {
        self.file = Mutex(file)
        self.sound = .allocate(capacity: 1)
        self.sound.initialize(to: sound)
    }

    deinit {
        sound.deinitialize(count: 1)
        sound.deallocate()
    }

    /// So much of the track was read from the disk, in frames.
    var read: Int { sound.pointee.written.load(ordering: .acquiring) }
    /// So much of it was played, in frames.
    var played: Int { sound.pointee.played.load(ordering: .acquiring) }

    /// Fills the memory up. A track that cannot be read any further ends there.
    func readOn() {
        file.withLock { file in
            while !sound.pointee.isWhole, sound.pointee.space > 0 {
                if let piece = try? file.next(sound.pointee.space), piece.frameLength > 0 {
                    sound.pointee.write(piece.floatChannelData!, Int(piece.frameLength))
                } else {
                    sound.pointee.finish()
                }
            }
        }
    }
}
