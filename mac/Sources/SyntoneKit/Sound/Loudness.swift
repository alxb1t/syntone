import Foundation

/// All tracks are about as loud as each other. The web app has the same rule in
/// `web/src/player/loudness.ts`.
enum Loudness {
    private static let target = -16.0  // LUFS
    private static let most = 12.0  // dB; more would bring up the noise of a quiet track

    /// What brings a track of this loudness, in LUFS, to the one all have. Nil is not known, or silence.
    static func gain(for loudness: Double?) -> Double {
        guard let loudness else { return 1 }
        return pow(10, min(most, target - loudness) / 20)
    }
}
