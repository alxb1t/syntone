import AVFoundation
import Synchronization

/// One turn of a track that sounds, from its start or from a place in it.
///
/// Unchecked: `sound` is a pointer, as the audio thread may touch no object, whose references are
/// counted. It points to one place for as long as the voice lives, and what is there is made for
/// two threads.
package final class Voice: @unchecked Sendable {
    let sound: UnsafeMutablePointer<Sound>
    /// Those of its track, as it was given them: another turn of that track can have them from here.
    let beats: [Double]
    /// Nobody holds it but to read on. The audio thread never does.
    private let file: Mutex<TrackFile>
    /// In frames, as its file says.
    private let length: Int

    struct Silent: Error {}

    /// The file ends before the track does, after so many seconds of it.
    struct BrokenOff: Error { let seconds: Double }

    /// So much of a track is left at least, in frames, wherever it is to begin: its two fades have room.
    static let shortest = 2 * Fades.atEnd

    /// The seconds after `place`, where it begins, are read then. Away from the caller, who need not wait
    /// for the disk. `beats` are those of the track, in seconds as `place`, and `loudness` is its own, in
    /// LUFS.
    @concurrent package static func open(
        _ url: URL, at place: Double = 0, beats: [Double] = [], loudness: Double? = nil
    ) async throws -> Voice {
        let file = try TrackFile(url)
        let from = max(0, min(Int(place * Sound.rate), file.length - shortest))
        if from > 0 { file.go(to: from) }
        let voice = Voice(
            file, beats,
            Sound(
                length: file.length, from: from, beats: beats, gain: Loudness.gain(for: loudness)))
        voice.readOn()
        if voice.read == from { throw Silent() }
        return voice
    }

    private init(_ file: sending TrackFile, _ beats: [Double], _ sound: consuming Sound) {
        length = file.length
        self.file = Mutex(file)
        self.beats = beats
        self.sound = .allocate(capacity: 1)
        self.sound.initialize(to: sound)
    }

    deinit {
        sound.deinitialize(count: 1)
        sound.deallocate()
    }

    /// The track was read from the disk up to here, in frames from its start.
    var read: Int { sound.pointee.written.load(ordering: .acquiring) }
    /// Where it is, in frames from the start of the track.
    var played: Int { sound.pointee.played.load(ordering: .acquiring) }
    var hasStarted: Bool { sound.pointee.hasStarted }
    /// Once it has started: in how many frames it comes in.
    var fadeIn: Int { sound.pointee.fade.load(ordering: .relaxed) }
    /// How strong it pulses. A change is heard at once.
    func pulse(_ strength: PulseStrength) {
        sound.pointee.depth.store(strength.depth, ordering: .relaxed)
    }
    /// Nothing is heard of it any more, whether it has started or not.
    var isOver: Bool { sound.pointee.isOver }

    /// Nil unless it ends before its time.
    var fault: BrokenOff? {
        guard sound.pointee.isWhole, read < length else { return nil }
        return BrokenOff(seconds: Double(read) / Sound.rate)
    }

    /// Fills the memory up. A track that cannot be read any further ends there.
    func readOn() {
        file.withLock { file in
            while !sound.pointee.isWhole, sound.pointee.space > 0 {
                if let piece = try? file.next(sound.pointee.space), piece.frameLength > 0 {
                    sound.pointee.write(piece.floatChannelData!, Int(piece.frameLength))
                } else {
                    sound.pointee.breakOff()
                }
            }
        }
    }
}
