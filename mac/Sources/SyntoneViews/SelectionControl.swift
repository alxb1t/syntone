import AppKit
import SwiftUI
import SyntoneKit

/// Says what is played, and opens the choice of something else.
struct SelectionControl: View {
    let player: Player

    @Environment(Hands.self) private var hands
    @State private var menu = SelectionMenu()

    var body: some View {
        let label = player.selection.label
        let count = inWords(player.library.count(of: player.selection))
        Control(
            name: "\(label), \(count)",
            look: Look(ink: Tokens.Colour.text1, radius: Tokens.Radius.r3)
        ) {
            hands.openMenu(menu.items(for: player))
        } label: {
            HStack(spacing: Tokens.Space.s2) {
                Text(label).style(.control).frame(maxWidth: .infinity, alignment: .leading)
                Text(count).style(.label).foregroundStyle(Tokens.Colour.text2).fixedSize()
                Icon(name: "chevron.down", size: 10.5, weight: .semibold, width: 16)
                    .foregroundStyle(Tokens.Colour.text2)
            }
            .lineLimit(1)
            .padding(.leading, Tokens.Space.s4 + 1)
            .padding(.trailing, Tokens.Space.s3 + 1)
            .frame(height: Tokens.Height.button)
        }
        .disabled(player.library.tracks.isEmpty)
    }
}

/// `4 tracks`
func inWords(_ count: Int) -> String { "\(count) \(count == 1 ? "track" : "tracks")" }

/// A plain menu, until the picker is there.
@MainActor private final class SelectionMenu: NSObject {
    private var player: Player?

    func items(for player: Player) -> NSMenu {
        self.player = player
        let menu = NSMenu()
        menu.autoenablesItems = false
        for selection in player.library.selections {
            let count = player.library.count(of: selection)
            let item = NSMenuItem(
                title: "\(selection.label) (\(count))", action: #selector(choose),
                keyEquivalent: "")
            item.target = self
            item.representedObject = selection
            item.isEnabled = count > 0
            item.state = selection == player.selection ? .on : .off
            menu.addItem(item)
        }
        return menu
    }

    @objc private func choose(_ item: NSMenuItem) {
        if let selection = item.representedObject as? Selection { player?.choose(selection) }
    }
}
