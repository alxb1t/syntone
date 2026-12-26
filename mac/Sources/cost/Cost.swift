import AppKit
import SyntoneKit
import SyntoneViews

/// Tells what the app with its window costs this Mac while it plays and while it is paused, at volume 0.
/// `mac/cost.sh` starts it; `mac/README.md` says how to read what it prints.
///
/// The window is the real one, and in front, or nothing would be drawn. But so little of it shows, 1 %,
/// that nobody sees it, and the mouse goes through it.
@main @MainActor final class Cost {
    private enum State: String, CaseIterable {
        case closed = "playing, window closed"
        case seen = "playing, window seen"
        /// Only where the windows of other apps cover it wholly. Else it has no pieces.
        case covered = "playing, window covered"
        case paused = "paused, window seen"
    }

    private let player: Player
    private let window: PlayerWindow
    /// Of each piece of each state.
    private var pieces: [State: [Load]] = [:]

    static func main() async throws {
        let arguments = Array(CommandLine.arguments.dropFirst())
        guard arguments.count == 2, let minutes = Double(arguments[1]) else {
            fatalError("cost <music folder> <minutes for each state>")
        }
        NSApplication.drawTextAsDesigned()
        NSApplication.shared.setActivationPolicy(.accessory)
        NSApplication.shared.finishLaunching()
        let cost = Cost(playing: URL(filePath: arguments[0]))
        // AppKit is to have its events, as in the app.
        Task {
            do { try await cost.run(for: minutes * 60) } catch { fatalError("\(error)") }
            exit(0)
        }
        NSApplication.shared.run()
    }

    private init(playing folder: URL) {
        let defaults = UserDefaults(suiteName: folder.appending(path: "defaults").path)!
        defaults.set(0.0, forKey: "volume")
        player = Player(library: LibraryFile(in: folder), output: Output(), defaults: defaults)
        window = PlayerWindow(for: player, reducesMotion: false)
        window.alphaValue = 0.01
        window.ignoresMouseEvents = true
        // Whoever sits at this Mac may go to another space meanwhile.
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    }

    /// The states take turns, so that what else goes on at this Mac is in all of them.
    private func run(for seconds: Double) async throws {
        guard player.volume == 0 else { fatalError("it would sound") }
        await player.load()
        let piece = min(10, seconds)
        let rounds = Int((seconds / piece).rounded(.up))
        for _ in 0..<rounds {
            for state in State.allCases {
                bring(about: state)
                try await Task.sleep(for: .seconds(3))  // the fades are over
                let wasSo = isSo(state)
                let load = try await Load.measure(for: piece)
                if wasSo, isSo(state) { pieces[state, default: []].append(load) }
            }
        }
        window.close()
        report()
    }

    private func bring(about state: State) {
        if state == .paused { player.pause() } else if !player.isPlaying { player.play() }
        window.level = state == .covered ? .normal : .floating
        switch state {
        case .closed: window.orderOut(nil)
        case .covered: window.orderBack(nil)
        case .seen, .paused: window.orderFrontRegardless()
        }
    }

    /// Whether macOS says so too.
    private func isSo(_ state: State) -> Bool {
        window.occlusionState.contains(.visible) == (state == .seen || state == .paused)
    }

    private func report() {
        let line = { (parts: [String]) in
            print(zip([28, 9, 9, 9, 9, 0], parts).map { $1.padded(to: $0) }.joined())
        }
        line(["", "app", "its GPU", "server", "its GPU", "pieces"])
        for state in State.allCases {
            let loads = pieces[state, default: []]
            let parts: [KeyPath<Load, Double>] = [\.app, \.appGPU, \.server, \.serverGPU]
            let middles = parts.map { part in
                let sorted = loads.map { $0[keyPath: part] }.sorted()
                return sorted.isEmpty ? "-" : String(format: "%.2f", sorted[sorted.count / 2])
            }
            line([state.rawValue] + middles + ["\(loads.count)"])
        }
    }
}

extension String {
    fileprivate func padded(to width: Int) -> String {
        self + String(repeating: " ", count: max(0, width - count))
    }
}
