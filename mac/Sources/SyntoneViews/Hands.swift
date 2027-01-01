import Accessibility
import AppKit
import Observation
import SyntoneKit

/// What the operator's hands do in the window, as far as its controls have to know it.
@MainActor @Observable final class Hands {
    /// The focus shows only when a key has brought it there: a click leaves it behind too, and so does
    /// macOS when a window opens. Where it does not show, no control has keys of its own.
    private(set) var isFocusShown = false
    /// Nobody has moved the focus yet, so where it is it was put by macOS.
    @ObservationIgnored private var isUntouched = true
    /// The one question that a control asks before it does something.
    let question: TwoSteps
    /// The control that asks it, from the top left corner of the window.
    @ObservationIgnored var questionPlace = CGRect.null
    let picker: Picker
    let trackList: TrackList
    /// Whether one of the two lay over the player as the last click began.
    @ObservationIgnored private var wasCovered = false
    /// Whether the last press was the second one of a double click, or of a key that is held down.
    @ObservationIgnored private var isRepeat = false

    /// That of the drawn background.
    @ObservationIgnored let time: Time
    /// Ends the app.
    @ObservationIgnored let quit: () -> Void
    /// Tells VoiceOver, wherever it stands in the window.
    @ObservationIgnored let say: (String) -> Void

    init(
        for player: Player, question: TwoSteps = TwoSteps(), time: Time = .system,
        quit: @escaping () -> Void = { NSApplication.shared.terminate(nil) },
        say: @escaping (String) -> Void = { AccessibilityNotification.Announcement($0).post() }
    ) {
        picker = Picker(for: player)
        trackList = TrackList(for: player)
        (self.question, self.time, self.quit, self.say) = (question, time, quit, say)
    }

    /// The window closes. When it opens again nothing waits for an answer, and the focus shows nowhere.
    func letGo() {
        picker.close()
        trackList.close()
        question.callOff()
        (isFocusShown, isUntouched) = (false, true)
    }

    /// The window calls it with each event, before a control has it. False when the event has done its part
    /// by that.
    func letThrough(_ event: NSEvent, to window: NSWindow) -> Bool {
        // From the top left corner.
        let place = window.contentView?.convert(event.locationInWindow, from: nil) ?? .zero
        // One press of Esc does one thing: only when it calls nothing off does it close the window.
        if event.type == .keyDown, event.keyCode == Key.escape, event.isARepeat || question.isAsked
        {
            question.callOff()
            return false
        }
        see(event, at: place)
        if isForWhatCovers(event, at: place) { return false }
        guard event.type == .keyDown, event.isTab else { return true }
        return moveFocus(from: window.firstResponder !== window)
    }

    private func see(_ event: NSEvent, at place: CGPoint) {
        if event.isClick {
            isRepeat = event.clickCount > 1
            (isFocusShown, isUntouched) = (false, false)
            if !questionPlace.contains(place) { question.callOff() }
        } else if event.type == .keyDown {
            isRepeat = event.isARepeat
        }
    }

    /// Whether the picker or the track list lies over the player. They are never open at once.
    var isCovered: Bool { picker.isOpen || trackList.isOpen }

    /// The list takes the place of the picker. Without a track to list, all stays as it is.
    func openOrCloseTrackList() {
        if !trackList.isOpen, !trackList.tracks.isEmpty { picker.close() }
        trackList.openOrClose()
    }

    /// Whether this event is the picker's or the track list's, and nobody else's. `see` has seen it before.
    private func isForWhatCovers(_ event: NSEvent, at place: CGPoint) -> Bool {
        if event.isClick { return isClickForWhatCovers(event, at: place) }
        return event.type == .keyDown && isCovered && isKeyForWhatCovers(event)
    }

    /// One beside it closes it, and does nothing else.
    private func isClickForWhatCovers(_ event: NSEvent, at place: CGPoint) -> Bool {
        // The first press of a double click has opened it or closed it, and what the second one would
        // press came or was uncovered by that.
        if event.clickCount > 1 { return isCovered != wasCovered }
        wasCovered = isCovered
        let own =
            picker.isOpen ? [picker.place, picker.controlPlace] : [trackList.place]
        guard isCovered, !own.contains(where: { $0.contains(place) }) else { return false }
        picker.close()
        trackList.close()
        return true
    }

    private func isKeyForWhatCovers(_ event: NSEvent) -> Bool {
        var key = OverlayKey(event)
        if key == nil, isFocusShown, PlayerKey(event) == .playOrPause { key = .choose }
        guard let key else { return false }
        // Held down since it has opened it, it would choose at once.
        if key == .choose, event.isARepeat { return true }
        if picker.isOpen { picker.press(key) } else if !trackList.press(key) { return false }
        switch key {
        case .move, .next: isFocusShown = true
        case .choose, .close: break
        }
        return true
    }

    /// Tab was pressed. The first one shows where the focus is, and gives false: it is not to move.
    private func moveFocus(from hasFocus: Bool) -> Bool {
        defer { (isFocusShown, isUntouched) = (true, false) }
        return !(isUntouched && hasFocus)
    }

    /// The first press asks, and the second gives true: it is to be done now.
    func press(for track: String) -> Bool {
        // A press by VoiceOver comes without an event.
        defer { isRepeat = false }
        return question.press(for: track, isRepeat: isRepeat)
    }
}
