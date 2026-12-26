import AppKit
import Observation
import SwiftUI
import SyntoneKit

/// The choice of what is played: `docs/design/spec.md`, section 5.2. It is one of the operator's hands, for
/// while it is open it has its keys and each click before all else in the window.
@MainActor @Observable final class Picker {
    private(set) var isOpen = false
    /// Where the keyboard is in it. It stays there when the last track of that goes.
    private(set) var at = Selection.everything
    /// Where it is, from the top left corner of the window, and where the control that opens it.
    @ObservationIgnored var place = CGRect.null
    @ObservationIgnored var controlPlace = CGRect.null
    private let player: Player

    init(for player: Player) { self.player = player }

    /// It counts them anew after each change of the library.
    var choices: Choices { Choices(of: player.library) }

    func openOrClose() {
        guard !isOpen, let start = choices.start(at: player.selection) else { return close() }
        (at, isOpen) = (start, true)
    }

    func close() { isOpen = false }

    /// It applies at once. One whose last track has just gone is none.
    func choose(_ selection: Selection) {
        guard choices.count(of: selection) > 0 else { return }
        player.choose(selection)
        close()
    }

    func press(_ key: PickerKey) {
        switch key {
        case .move(let way): at = choices.step(from: at, way)
        case .next(let isBackwards): at = choices.next(after: at, isBackwards: isBackwards)
        case .choose: choose(at)
        case .close: close()
        }
    }
}

struct PickerPanel: View {
    let player: Player
    let picker: Picker

    @FocusState private var focus: Selection?

    var body: some View {
        let choices = picker.choices
        VStack(spacing: Tokens.Space.s2) {
            ForEach(choices.rows.first ?? [], id: \.selection, content: favourites)
            VStack(spacing: Tokens.Space.s1) {
                line("") { ForEach(moods, id: \.self, content: heading) }
                ForEach(Array(choices.rows.dropFirst().enumerated()), id: \.offset) { i, cells in
                    line(categories[i], isCurrent: cells.contains(where: isOn)) {
                        ForEach(cells, id: \.selection) { cell($0, category: categories[i]) }
                    }
                }
            }
        }
        .padding(Tokens.Space.s2 + 1)
        .frame(width: PlayerWindow.size.width - 2 * Tokens.Space.s4)
        .background { shape.fill(Self.ground) }
        .overlay { shape.strokeBorder(Tokens.Colour.line) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Selection")
        .accessibilityAction(.escape) { picker.close() }
        .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .global)
        } action: {
            picker.place = $0
        }
        .onChange(of: picker.at, initial: true) { focus = picker.at }
    }

    private static let ground: some ShapeStyle = Tokens.Colour.bg1.opacity(0.94)
        .shadow(.drop(color: .black.opacity(0.45), radius: 40, y: 16))

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: Tokens.Radius.r4, style: .circular)
    }

    private var categories: [String] { ["Any"] + player.library.categories.map(\.name) }
    private var moods: [String] { ["Any"] + player.library.moods }

    private func isOn(_ cell: Choices.Cell) -> Bool { cell.selection == player.selection }

    private func favourites(_ cell: Choices.Cell) -> some View {
        button(cell, name: "Favourites", radius: Tokens.Radius.r3) {
            HStack(spacing: 10) {
                Icon(name: "heart.fill", size: 13, weight: .medium, width: 18)
                    .foregroundStyle(Tokens.Colour.accent)
                Text("Favourites")
                    .style(.control.with(size: 14))
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text("\(cell.count)")
                    .style(.control.with(weight: 500))
                    .foregroundStyle(isOn(cell) ? Tokens.Colour.accent : Tokens.Colour.text2)
            }
            .padding(.horizontal, 15)
            .frame(height: 48)
        }
    }

    /// A row of the grid, with its name before it.
    private func line(
        _ name: String, isCurrent: Bool = false, @ViewBuilder cells: () -> some View
    ) -> some View {
        HStack(spacing: Tokens.Space.s1) {
            Text(name)
                .style(.label.with(size: 13))
                .foregroundStyle(isCurrent ? Tokens.Colour.text1 : Tokens.Colour.text2)
                .lineLimit(2)
                .padding(.leading, Tokens.Space.s2)
                .frame(width: 108, alignment: .leading)
                // Each cell says it.
                .accessibilityHidden(true)
            cells()
        }
    }

    private func heading(_ mood: String) -> some View {
        Text(mood)
            .style(.label.with(size: 11))
            .foregroundStyle(Tokens.Colour.text3)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity)
            .frame(height: 24)
            .accessibilityHidden(true)
    }

    private func cell(_ cell: Choices.Cell, category: String) -> some View {
        var mood: String?
        if case .tracks(_, let its) = cell.selection { mood = its }
        return button(
            cell, name: "\(category), \(mood ?? "any mood")", radius: Tokens.Radius.r2
        ) {
            Text("\(cell.count)")
                .style(.label.with(size: 16, line: 20, weight: isOn(cell) ? 600 : 500))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity)
                // With more of them it is lower, so that 8 have their place.
                .frame(height: player.library.categories.count > 5 ? 40 : 48)
        }
    }

    /// One without a track cannot be pressed, but keeps the focus when its last one goes.
    private func button(
        _ cell: Choices.Cell, name: String, radius: Double, @ViewBuilder label: () -> some View
    ) -> some View {
        let isEmpty = cell.count == 0
        var look = Look(
            fill: Tokens.Colour.bg2, ink: Tokens.Colour.text1, edge: Tokens.Colour.line,
            radius: radius)
        look.opacityOff = 0.62
        if isOn(cell) {
            (look.fill, look.fillHover) = (Tokens.Colour.accentWash, Tokens.Colour.accentWash)
            (look.ink, look.inkHover) = (Tokens.Colour.accent, Tokens.Colour.accent)
            look.edge = Tokens.Colour.accent
        } else if isEmpty {
            (look.fill, look.ink, look.edge) = (.clear, Tokens.Colour.text3, nil)
        }
        return Control(
            name: "\(name), \(inWords(cell.count))", look: look, isAtItsEnd: isEmpty
        ) {
            picker.choose(cell.selection)
        } label: {
            label()
        }
        .accessibilityAddTraits(isOn(cell) ? [.isToggle, .isSelected] : .isToggle)
        .focused($focus, equals: cell.selection)
    }
}
