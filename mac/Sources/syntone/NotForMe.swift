import SwiftUI
import SyntoneKit

/// The button that asks before it does it. Esc, a click anywhere else and another track call the
/// question off.
struct NotForMe: View {
    /// The `id` of the track that it would remove.
    let track: String
    let remove: () -> Void

    @State private var steps = TwoSteps()
    @State private var isUnderPointer = false
    @State private var monitor: Any?

    var body: some View {
        let isAsking = steps.isAsking(for: track)
        Button(isAsking ? "Remove?" : "Not for me", systemImage: "xmark.circle") {
            if steps.press(for: track, isRepeat: Self.isRepeat) { remove() }
        }
        .foregroundStyle(isAsking ? .red : .primary)
        .onHover { isUnderPointer = $0 }
        .onChange(of: track) { steps.callOff() }
        .onAppear {
            // It sees each event before the window does, and lets all of them pass.
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .keyDown]) {
                let isEsc = $0.type == .keyDown && $0.keyCode == 53
                if isEsc || $0.type == .leftMouseDown && !isUnderPointer { steps.callOff() }
                return $0
            }
        }
        .onDisappear {
            monitor.map(NSEvent.removeMonitor)
            monitor = nil
        }
    }

    /// Whether the press is the second one of a double click, or of a key that is held down.
    private static var isRepeat: Bool {
        guard let event = NSApp.currentEvent else { return false }
        return switch event.type {
        case .leftMouseDown, .leftMouseUp: event.clickCount > 1
        case .keyDown: event.isARepeat
        default: false
        }
    }
}
