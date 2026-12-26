import SwiftUI
import SyntoneKit

@main
struct SyntoneApp: App {
    @State private var player: Player
    private let controlCentre: ControlCentre
    private let sleep: Sleep

    init() {
        let folder = LibraryFile.folder(ProcessInfo.processInfo.environment)
        let player = Player(
            library: LibraryFile(in: folder), output: Output(), defaults: .standard)
        self.player = player
        controlCentre = ControlCentre(for: player)
        sleep = Sleep(pausing: player)
    }

    var body: some Scene {
        Window("syntone", id: "test") {
            TestWindow(player: player)
                .task { await player.load() }
        }
        .windowResizability(.contentSize)
    }
}
