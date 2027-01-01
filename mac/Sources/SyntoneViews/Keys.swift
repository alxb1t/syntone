import AppKit
import SyntoneKit

/// The codes of keys that are in the same place on every keyboard.
enum Key {
    static let escape: UInt16 = 53
}

extension NSEvent.EventTypeMask {
    /// A button of the mouse goes down, whichever.
    static let clicks: Self = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
}

extension NSEvent {
    var isClick: Bool { NSEvent.EventTypeMask.clicks.contains(.init(type: type)) }

    /// Caps Lock is none, nor are the flags that the arrows have.
    fileprivate var hasModifier: Bool {
        !modifierFlags.isDisjoint(with: [.command, .control, .option, .shift])
    }

    /// Whether it is Tab, also with Shift.
    var isTab: Bool { specialKey == .tab || specialKey == .backTab }
}

/// What the keys of the player do: `docs/design/spec.md`, section 5.6.
enum PlayerKey: Equatable {
    case playOrPause, next, previous, like, trackList
    case pulse(PulseStrength)

    /// Nil when the key is not one of the player's. With Cmd and the like a key is the menu's or macOS's.
    init?(_ event: NSEvent) {
        guard event.type == .keyDown, !event.hasModifier else { return nil }
        switch event.specialKey {
        case .leftArrow: self = .previous
        case .rightArrow: self = .next
        case .some: return nil
        case nil:
            guard let character = Self.character(of: event) else { return nil }
            switch character {
            case " ": self = .playOrPause
            case "l": self = .like
            case "t": self = .trackList
            default:
                guard let step = character.wholeNumberValue,
                    PulseStrength.allCases.indices.contains(step - 1)
                else { return nil }
                self = .pulse(PulseStrength.allCases[step - 1])
            }
        }
    }

    /// What the key types. Where that is no Latin letter, as on a Cyrillic keyboard, it is the one that
    /// stands in its place on a Latin one, and so it is with the digits that want Shift on a French one.
    private static func character(of event: NSEvent) -> Character? {
        let typed = event.charactersIgnoringModifiers?.lowercased().first
        if let typed, typed == " " || typed.isASCII && (typed.isLetter || typed.isNumber) {
            return typed
        }
        return places[event.keyCode]
    }

    private static let places: [UInt16: Character] = [
        17: "t", 18: "1", 19: "2", 20: "3", 21: "4", 37: "l", 49: " ",
    ]

    /// Whether this one has done its part. macOS beeps for one that means nothing, but not again and again
    /// while it is held down.
    @MainActor static func take(_ event: NSEvent, for player: Player, with hands: Hands) -> Bool {
        guard let key = PlayerKey(event) else { return event.isARepeat && !event.isTab }
        if !event.isARepeat { key.act(on: player, with: hands) }
        return true
    }

    @MainActor func act(on player: Player, with hands: Hands) {
        switch self {
        case .playOrPause: if player.isPlaying { player.pause() } else { player.play() }
        case .next: player.next()
        case .previous: player.previous()
        case .like:
            if let track = player.track { player.setLiked(!track.isLiked, of: track.id) }
        case .pulse(let strength):
            guard player.isLoaded, player.track != nil else { return }
            player.setPulse(strength)
            // VoiceOver reads the chip only where it stands.
            hands.say("Pulse \(strength.rawValue.lowercased())")
        case .trackList: hands.openOrCloseTrackList()
        }
    }
}

/// What the keys do while the picker or the track list is open: `docs/design/spec.md`, sections 5.2 and
/// 5.7. Space chooses too, but only where the focus shows, as on any control. The rest are the player's.
enum OverlayKey: Equatable {
    case move(Choices.Way)
    case next(isBackwards: Bool)
    case choose, close

    init?(_ event: NSEvent) {
        if event.isTab {
            self = .next(isBackwards: event.modifierFlags.contains(.shift))
            return
        }
        if event.hasModifier { return nil }
        switch event.specialKey {
        case .upArrow: self = .move(.up)
        case .downArrow: self = .move(.down)
        case .leftArrow: self = .move(.left)
        case .rightArrow: self = .move(.right)
        case .carriageReturn, .enter: self = .choose
        default:
            guard event.keyCode == Key.escape else { return nil }
            self = .close
        }
    }
}
