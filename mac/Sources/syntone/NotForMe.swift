import SwiftUI
import SyntoneKit

/// The button that asks before it does it. Esc, a click anywhere else and another track call the
/// question off.
struct NotForMe: View {
    /// The `id` of the track that it would remove.
    let track: String
    let remove: () -> Void

    @State private var steps = TwoSteps()
    /// Lies behind the button, and tells which clicks are on it.
    @State private var place = NSView()
    /// Whether the last click was the second one of a double click, or the last key is held down.
    @State private var isRepeat = false
    @State private var monitor: Any?

    var body: some View {
        let isAsking = steps.isAsking(for: track)
        Button(isAsking ? "Remove?" : "Not for me", systemImage: "xmark.circle") {
            if steps.press(for: track, isRepeat: isRepeat) { remove() }
            isRepeat = false
        }
        .foregroundStyle(isAsking ? .red : .primary)
        .background(Behind(view: place))
        .onChange(of: track) { steps.callOff() }
        .onAppear {
            // It sees each event before the window does, and lets all of them pass.
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .keyDown]) {
                see($0)
                return $0
            }
        }
        .onDisappear {
            monitor.map(NSEvent.removeMonitor)
            monitor = nil
        }
    }

    private func see(_ event: NSEvent) {
        if event.type == .keyDown {
            isRepeat = event.isARepeat
            if event.keyCode == 53 { steps.callOff() }  // Esc
        } else {
            isRepeat = event.clickCount > 1
            if !isOnIt(event) { steps.callOff() }
        }
    }

    private func isOnIt(_ click: NSEvent) -> Bool {
        click.window == place.window
            && place.bounds.contains(place.convert(click.locationInWindow, from: nil))
    }
}

private struct Behind: NSViewRepresentable {
    let view: NSView

    func makeNSView(context: Context) -> NSView { view }
    func updateNSView(_: NSView, context: Context) {}
}
