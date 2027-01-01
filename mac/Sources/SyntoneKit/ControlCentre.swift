import Foundation
import Observation

/// Joins the player with the media keys, the buttons of headphones and Control Centre. The app holds
/// one for as long as it runs.
@MainActor public final class ControlCentre {
    /// What can be pressed there. The place in the track is moved there too: `MediaCentre.onPlace`.
    enum Command: CaseIterable {
        case play, pause, toggle, next, previous
    }

    /// What is shown there. The place moves on by itself while it plays.
    struct Shown: Equatable {
        let name: String
        /// In seconds, as `place`.
        let length: Double
        let isPlaying: Bool
        let place: Double
    }

    /// All that a change of can be seen there. `played` is not shown, but moves on with the sound, and
    /// `place` is here for a move within the track, by whomever.
    private struct State: Equatable, Sendable {
        let track: Track?
        let isPlaying: Bool
        let hasPrevious: Bool
        let played: Int
        let place: Double
    }

    private let player: Player
    private let centre: any MediaCentre
    private let time: Time
    /// What was told last, of which track, and when.
    private var told: (track: String?, shown: Shown?, at: Duration)
    private var allowed: Set<Command> = []
    private var watching: Task<Void, Never>?

    public convenience init(for player: Player) {
        self.init(for: player, on: SystemMediaCentre(), time: .system)
    }

    init(for player: Player, on centre: any MediaCentre, time: Time) {
        (self.player, self.centre, self.time) = (player, centre, time)
        told = (nil, nil, time.now())
        centre.onCommand = { [weak self] in self?.obey($0) }
        centre.onPlace = { [weak self] in self?.move(to: $0) }
        watching = Task { [weak self] in
            let states = Observations {
                State(
                    track: player.track, isPlaying: player.isPlaying,
                    hasPrevious: player.hasPrevious, played: player.played, place: player.place)
            }
            for await _ in states { self?.tell() }
        }
    }

    isolated deinit { watching?.cancel() }

    private func obey(_ command: Command) {
        switch command {
        case .play: player.play()
        case .pause: player.pause()
        case .toggle: if player.isPlaying { player.pause() } else { player.play() }
        case .next: player.next()
        case .previous: player.previous()
        }
    }

    /// The place is told again in any case, as if nothing was told before: the track may not be where the
    /// bar was let go, for a place too near its end is held to it.
    private func move(to place: Double) {
        player.seek(to: place)
        told.shown = nil
        tell()
    }

    /// Tells what has changed. The place is no change as long as it is where it was to be by now, to a
    /// second: the sound may have waited for the disk, or for other loudspeakers.
    private func tell() {
        var allowed: Set<Command> = []
        if player.track != nil { allowed = Set(Command.allCases) }
        if !player.hasPrevious { allowed.remove(.previous) }
        if allowed != self.allowed {
            self.allowed = allowed
            centre.allow(allowed, place: player.track != nil)
        }

        let now = time.now()
        let shown = player.track.map {
            Shown(
                name: $0.name, length: $0.length, isPlaying: player.isPlaying, place: player.place)
        }
        if let shown, let before = told.shown, told.track == player.track?.id {
            let since = before.isPlaying ? (now - told.at) / .seconds(1) : 0
            let isSame =
                (shown.name, shown.length, shown.isPlaying)
                == (before.name, before.length, before.isPlaying)
            if isSame, abs(shown.place - before.place - since) <= 1 { return }
        } else if shown == told.shown {
            return
        }
        told = (player.track?.id, shown, now)
        centre.show(shown)
    }
}
