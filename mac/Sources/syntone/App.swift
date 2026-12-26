import SwiftUI
import SyntoneKit

@main
struct SyntoneApp: App {
    @State private var player: Player

    init() {
        let folder = LibraryFile.folder(ProcessInfo.processInfo.environment)
        player = Player(
            library: LibraryFile(in: folder), output: Output(), defaults: .standard)
    }

    var body: some Scene {
        Window("syntone", id: "test") {
            TestWindow(player: player)
                .task { await player.load() }
        }
        .windowResizability(.contentSize)
    }
}
