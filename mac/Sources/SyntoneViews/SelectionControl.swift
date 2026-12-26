import SwiftUI
import SyntoneKit

/// Says what is played, and opens the picker and closes it.
struct SelectionControl: View {
    let player: Player
    let picker: Picker

    @FocusState private var isFocused: Bool

    var body: some View {
        let label = player.selection.label
        let count = inWords(player.library.count(of: player.selection))
        var look = Look(ink: Tokens.Colour.text1, radius: Tokens.Radius.r3)
        if picker.isOpen { (look.fill, look.edge) = (Tokens.Colour.bg2, Tokens.Colour.line2) }
        return Control(name: "\(label), \(count)", look: look) {
            picker.openOrClose()
        } label: {
            HStack(spacing: Tokens.Space.s2) {
                Text(label).style(.control).frame(maxWidth: .infinity, alignment: .leading)
                Text(count).style(.label).foregroundStyle(Tokens.Colour.text2).fixedSize()
                Icon(
                    name: picker.isOpen ? "chevron.up" : "chevron.down", size: 10.5,
                    weight: .semibold, width: 16
                )
                .foregroundStyle(Tokens.Colour.text2)
            }
            .lineLimit(1)
            .padding(.leading, Tokens.Space.s4 + 1)
            .padding(.trailing, Tokens.Space.s3 + 1)
            .frame(height: Tokens.Height.button)
        }
        .accessibilityValue(picker.isOpen ? "expanded" : "collapsed")
        .disabled(player.library.tracks.isEmpty)
        .focused($isFocused)
        .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .global)
        } action: {
            picker.controlPlace = $0
        }
        // The focus was in the picker, which goes.
        .onChange(of: picker.isOpen) { if !picker.isOpen { isFocused = true } }
    }
}

/// `4 tracks`
func inWords(_ count: Int) -> String { "\(count) \(count == 1 ? "track" : "tracks")" }
