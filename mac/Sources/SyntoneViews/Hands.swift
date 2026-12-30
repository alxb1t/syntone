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
    /// Whether the picker was open as the last click began.
    @ObservationIgnored private var wasPickerOpen = false
    /// Whether the last press was the second one of a double click, or of a key that is held down.
    @ObservationIgnored private var isRepeat = false

    /// That of the drawn background.
    @ObservationIgnored let time: Time
    /// Ends the app.
    @ObservationIgnored let quit: () -> Void

    init(
        for player: Player, question: TwoSteps = TwoSteps(), time: Time = .system,
        quit: @escaping () -> Void = { NSApplication.shared.terminate(nil) }
    ) {
        picker = Picker(for: player)
        (self.question, self.time, self.quit) = (question, time, quit)
    }

    /// The window closes. When it opens again nothing waits for an answer, and the focus shows nowhere.
    func letGo() {
        picker.close()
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
        if isForPicker(event, at: place) { return false }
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

    /// Whether this event is the picker's, and nobody else's. `see` has seen it before.
    private func isForPicker(_ event: NSEvent, at place: CGPoint) -> Bool {
        if event.isClick { return isClickForPicker(event, at: place) }
        return event.type == .keyDown && picker.isOpen && isKeyForPicker(event)
    }

    /// One beside it closes it, and does nothing else.
    private func isClickForPicker(_ event: NSEvent, at place: CGPoint) -> Bool {
        // The first press of a double click has opened it or closed it, and what the second one would
        // press came or was uncovered by that.
        if event.clickCount > 1 { return picker.isOpen != wasPickerOpen }
        wasPickerOpen = picker.isOpen
        guard picker.isOpen, !picker.place.contains(place), !picker.controlPlace.contains(place)
        else { return false }
        picker.close()
        return true
    }

    private func isKeyForPicker(_ event: NSEvent) -> Bool {
        var key = PickerKey(event)
        if key == nil, isFocusShown, PlayerKey(event) == .playOrPause { key = .choose }
        guard let key else { return false }
        switch key {
        // Held down since it has opened the picker, it would choose at once.
        case .choose: if event.isARepeat { return true }
        case .move, .next: isFocusShown = true
        case .close: break
        }
        picker.press(key)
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
