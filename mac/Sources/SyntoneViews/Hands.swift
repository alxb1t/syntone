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
    /// Where the mouse is. macOS keeps the keyboard there until it is closed, so a test puts its own here.
    @ObservationIgnored var openMenu: (NSMenu) -> Void = {
        $0.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
    }
    /// Whether the last press was the second one of a double click, or of a key that is held down.
    @ObservationIgnored private var isRepeat = false

    init(question: TwoSteps = TwoSteps()) { self.question = question }

    /// The window calls it with each event, before a control has it. `place` is where the mouse is, from
    /// the top left corner.
    func see(_ event: NSEvent, at place: CGPoint) {
        switch event.type {
        case .leftMouseDown, .rightMouseDown, .otherMouseDown:
            isRepeat = event.clickCount > 1
            (isFocusShown, isUntouched) = (false, false)
            if !questionPlace.contains(place) { question.callOff() }
        case .keyDown:
            isRepeat = event.isARepeat
            if event.keyCode == Key.escape { question.callOff() }
        default: break
        }
    }

    /// Tab was pressed. The first one shows where the focus is, and gives false: it is not to move.
    func moveFocus(from hasFocus: Bool) -> Bool {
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
