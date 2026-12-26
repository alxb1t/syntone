import SwiftUI
import SyntoneKit

@main
struct SyntoneApp: App {
    @State private var player: Player

    init() {
        let folder = LibraryFile.folder(ProcessInfo.processInfo.environment)
        // Only from the command line so far: `make mac MAC_ARGS="-volume 0"` is without a sound.
        let volume = UserDefaults.standard.object(forKey: "volume").map { _ in
            UserDefaults.standard.double(forKey: "volume")
        }
        player = Player(library: LibraryFile(in: folder), output: Output(volume: volume ?? 100))
    }

    var body: some Scene {
        Window("syntone", id: "test") {
            TestWindow(player: player)
                .task { await player.load() }
        }
        .windowResizability(.contentSize)
    }
}
