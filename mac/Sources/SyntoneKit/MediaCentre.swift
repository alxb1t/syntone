import MediaPlayer

/// Where macOS shows what plays, and gets the presses of the media keys. A test has one of its own.
@MainActor protocol MediaCentre: AnyObject {
    var onCommand: (ControlCentre.Command) -> Void { get set }
    /// The others are shown as such that cannot be pressed.
    func allow(_ commands: Set<ControlCentre.Command>)
    /// Nil is nothing.
    func show(_ playing: ControlCentre.Shown?)
}

/// The one of macOS.
@MainActor final class SystemMediaCentre: MediaCentre {
    var onCommand: (ControlCentre.Command) -> Void = { _ in }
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
        // The design has no way to go to another place in a track.
        MPRemoteCommandCenter.shared().changePlaybackPositionCommand.isEnabled = false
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
    }

    isolated deinit { for (command, target) in targets { command.removeTarget(target) } }

    func allow(_ commands: Set<ControlCentre.Command>) {
        for command in ControlCentre.Command.allCases {
            Self.remote(command).isEnabled = commands.contains(command)
        }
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
