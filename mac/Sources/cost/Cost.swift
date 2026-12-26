import AppKit
import SyntoneKit
import SyntoneViews

/// Tells what the app with its window costs this Mac while it plays and while it is paused, at volume 0, and
/// fails when that is above its `Limit`.
/// `mac/cost.sh` starts it; `mac/README.md` says how to read what it prints.
///
/// The window is the real one, and in front, or nothing would be drawn. But so little of it shows, 1 %,
/// that nobody sees it, and the mouse goes through it.
@main @MainActor final class Cost {
    private let player: Player
    private let window: PlayerWindow
    /// Of each piece of each scene.
    private var pieces: [Scene: [Load]] = [:]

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
            do { exit(try await cost.run(for: minutes * 60) ? 0 : 1) } catch {
                fatalError("\(error)")
            }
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

    /// The scenes take turns, so that what else goes on at this Mac is in all of them. False when the app
    /// takes too much.
    private func run(for seconds: Double) async throws -> Bool {
        guard player.volume == 0 else { fatalError("it would sound") }
        await player.load()
        let piece = min(10, seconds)
        let rounds = Int((seconds / piece).rounded(.up))
        let minutes = Double(rounds * Scene.allCases.count) * (piece + 3) / 60
        print(String(format: "measuring for %.0f minutes", minutes.rounded(.up)))
        fflush(stdout)
        for _ in 0..<rounds {
            for scene in Scene.allCases {
                bring(about: scene)
                try await Task.sleep(for: .seconds(3))  // the fades are over
                let wasSo = isSo(scene)
                let load = try await Load.measure(for: piece)
                if wasSo, isSo(scene) { pieces[scene, default: []].append(load) }
            }
        }
        window.close()
        report()
        let faults = Limit.faults(in: pieces.mapValues { $0.map(\.app) })
        print(faults.isEmpty ? "PASS" : "FAIL\n" + faults.joined(separator: "\n"))
        return faults.isEmpty
    }

    private func bring(about scene: Scene) {
        if scene == .paused { player.pause() } else if !player.isPlaying { player.play() }
        window.level = scene == .covered ? .normal : .floating
        switch scene {
        case .closed: window.orderOut(nil)
        case .covered: window.orderBack(nil)
        case .seen, .paused: window.orderFrontRegardless()
        }
    }

    /// Whether macOS says so too.
    private func isSo(_ scene: Scene) -> Bool {
        window.occlusionState.contains(.visible) == (scene == .seen || scene == .paused)
    }

    private func report() {
        let line = { (parts: [String]) in
            print(zip([28, 9, 9, 9, 9, 0], parts).map { $1.padded(to: $0) }.joined())
        }
        line(["", "app", "its GPU", "server", "its GPU", "pieces"])
        for scene in Scene.allCases {
            let loads = pieces[scene, default: []]
            guard !loads.isEmpty else {
                line([scene.rawValue, "-", "-", "-", "-", "0"])
                continue
            }
            // Its own limits are for the mean. What goes on besides it shows least in the middle.
            let middles = [\Load.appGPU, \.server, \.serverGPU].map { part in
                loads.map { $0[keyPath: part] }.sorted()[loads.count / 2]
            }
            let numbers = [Limit.mean(loads.map(\.app))] + middles
            line([scene.rawValue] + numbers.map { String(format: "%.2f", $0) } + ["\(loads.count)"])
        }
    }
}

extension String {
    fileprivate func padded(to width: Int) -> String {
        self + String(repeating: " ", count: max(0, width - count))
    }
}
