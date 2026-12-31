import AppKit
import SyntoneKit
import SyntoneViews

/// The app as `Sources/syntone/` starts it, but that nobody sees it, in the hands of a test: it does what it is
/// told line by line, and says how it is after each. It ends when nobody can tell it anything any more, so none
/// is left when the test itself is killed.
@main enum Trial {
    @MainActor static func main() {
        Thread.detachNewThread {
            while let line = readLine() {
                // Not by `perform`: what stands behind an end there waits until that one is over.
                DispatchQueue.main.async { MainActor.assumeIsolated { obey(line) } }
            }
            _exit(9)
        }
        // Longer than any test holds the library, also where the Mac is slow.
        SyntoneApp.startTrial(patience: 60)
        print("leaves")
    }

    @MainActor private static func obey(_ line: String) {
        // The first lines may come before the app is there and has read the library.
        guard let app = NSApplication.shared.delegate as? SyntoneApp, app.player.isLoaded else {
            return say("not yet")
        }
        switch line {
        case "like":
            if let track = app.player.track { app.player.setLiked(true, of: track.id) }
        // What macOS asks when the icon of the app that runs is clicked.
        case "click":
            _ = app.applicationShouldHandleReopen(.shared, hasVisibleWindows: app.window.isVisible)
        case "close": app.window.performClose(nil)
        case "asked": return say(app.isAskedToEnd ? "yes" : "no")
        // Whether what is typed at this Mac would come here.
        case "keys": return say(app.window.isKeyWindow ? "yes" : "no")
        // What macOS does with a key of a menu. It is not sent as an event, for which it could beep.
        case "cmd-q":
            // Not from the main queue, which would stand still while the app waits for its end.
            RunLoop.main.perform(inModes: [.common]) {
                MainActor.assumeIsolated {
                    say("quits")
                    if !press("q", 12) { say("no such key") }
                }
            }
            return
        default: break
        }
        say(
            (app.window.isVisible ? "open" : "closed")
                + (app.player.isSaving ? ", saving" : ", saved")
                // While the app waits for its end, and for a moment after that was called off, macOS has its
                // loop in this mode, and is deaf to another Cmd-Q.
                + (RunLoop.main.currentMode == .modalPanel ? ", ending" : ""))
    }

    @MainActor private static func press(_ key: String, _ code: UInt16) -> Bool {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: 0, context: nil,
            characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: code)
        return NSApplication.shared.mainMenu?.performKeyEquivalent(with: event!) ?? false
    }

    private static func say(_ what: String) {
        print(what)
        fflush(stdout)
    }
}
