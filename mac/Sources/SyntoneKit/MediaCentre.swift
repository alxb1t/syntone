import MediaPlayer

/// Where macOS shows what plays, and gets the presses of the media keys. A test has one of its own.
@MainActor protocol MediaCentre: AnyObject {
    var onCommand: (ControlCentre.Command) -> Void { get set }
    /// The place in the track that is asked for there, in seconds from its start.
    var onPlace: (Double) -> Void { get set }
    /// The others are shown as such that cannot be pressed, and without `place` the place cannot be
    /// moved there.
    func allow(_ commands: Set<ControlCentre.Command>, place: Bool)
    /// Nil is nothing.
    func show(_ playing: ControlCentre.Shown?)
}

/// The one of macOS.
@MainActor final class SystemMediaCentre: MediaCentre {
    var onCommand: (ControlCentre.Command) -> Void = { _ in }
    var onPlace: (Double) -> Void = { _ in }
    private var targets: [(command: MPRemoteCommand, target: Any)] = []

    private static func remote(_ command: ControlCentre.Command) -> MPRemoteCommand {
        let center = MPRemoteCommandCenter.shared()
        return switch command {
        case .play: center.playCommand
        case .pause: center.pauseCommand
        case .toggle: center.togglePlayPauseCommand
        case .next: center.nextTrackCommand
        case .previous: center.previousTrackCommand
        }
    }

    init() {
        targets = ControlCentre.Command.allCases.map { command in
            let remote = Self.remote(command)
            remote.isEnabled = false
            // On any thread, and one after the other in the order in which they were pressed.
            let target = remote.addTarget { @Sendable [weak self] _ in
                DispatchQueue.main.async { self?.onCommand(command) }
                return .success
            }
            return (remote, target)
        }
        let place = MPRemoteCommandCenter.shared().changePlaybackPositionCommand
        place.isEnabled = false
        let target = place.addTarget { @Sendable [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            let seconds = event.positionTime
            DispatchQueue.main.async { self?.onPlace(seconds) }
            return .success
        }
        targets.append((place, target))
    }

    isolated deinit { for (command, target) in targets { command.removeTarget(target) } }

    func allow(_ commands: Set<ControlCentre.Command>, place: Bool) {
        for command in ControlCentre.Command.allCases {
            Self.remote(command).isEnabled = commands.contains(command)
        }
        MPRemoteCommandCenter.shared().changePlaybackPositionCommand.isEnabled = place
    }

    func show(_ playing: ControlCentre.Shown?) {
        let center = MPNowPlayingInfoCenter.default()
        center.nowPlayingInfo = playing.map {
            [
                MPMediaItemPropertyTitle: $0.name,
                MPMediaItemPropertyPlaybackDuration: $0.length,
                MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
                MPNowPlayingInfoPropertyElapsedPlaybackTime: $0.place,
                MPNowPlayingInfoPropertyPlaybackRate: $0.isPlaying ? 1.0 : 0.0,
            ]
        }
        center.playbackState =
            switch playing?.isPlaying {
            case true: .playing
            case false: .paused
            case nil: .stopped
            }
    }
}
