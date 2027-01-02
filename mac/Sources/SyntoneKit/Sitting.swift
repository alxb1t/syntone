import Foundation

/// The session clock: how long sound has played in this sitting. The web app has the same rule in
/// `web/src/player/sitting.ts`.
struct Sitting: Equatable {
    /// So long without a sound ends a sitting.
    static let pause = Duration.seconds(30 * 60)

    private(set) var played: Duration = .zero
    /// When it was heard last, by the clock that gives `now` below.
    private(set) var last: Duration

    /// What was played, in whole seconds: a part of one is cut off.
    var seconds: Int { Int(played / .seconds(1)) }

    /// Another sitting starts then, if there is no sound before.
    var end: Duration { last + Self.pause }

    /// Whether another sitting starts at the time `now`, after so much sound that ends now.
    func isOver(at now: Duration, after sound: Duration = .zero) -> Bool {
        now - sound - last >= Self.pause
    }

    /// Brings it to the time `now`, after so much sound that ends now. It may be another one then.
    mutating func goOn(at now: Duration, after sound: Duration = .zero) {
        if isOver(at: now, after: sound) {
            self = Sitting(played: sound, last: now)
        } else if sound > .zero {
            self = Sitting(played: played + sound, last: now)
        }
    }

    /// `1:24:07`
    static func face(of seconds: Int) -> String {
        String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
    }
}
