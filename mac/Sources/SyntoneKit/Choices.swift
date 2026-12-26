/// All that can be selected, as the picker has it, and where its keys lead. The web app has the same rules
/// in `web/src/listen/grid.ts`.
public struct Choices: Equatable, Sendable {
    /// Without a track it cannot be chosen, and no key leads there.
    public struct Cell: Equatable, Sendable {
        public let selection: Selection
        public let count: Int
    }

    /// Of an arrow.
    public enum Way: CaseIterable, Sendable {
        case up, down, left, right
    }

    /// The Favourites alone, then any category and each, each with any mood and with each.
    public let rows: [[Cell]]

    public init(of library: Library) {
        let cell = { Cell(selection: $0, count: library.count(of: $0)) }
        let grid = ([nil] + library.categories.map(\.name)).map { category in
            ([nil] + library.moods).map { cell(.tracks(category: category, mood: $0)) }
        }
        rows = [[cell(.favourites)]] + grid
    }

    public func count(of selection: Selection) -> Int {
        rows.joined().first { $0.selection == selection }?.count ?? 0
    }

    /// Where it begins: at the current one, or at the first that can be chosen.
    public func start(at current: Selection) -> Selection? {
        let able = rows.joined().filter { $0.count > 0 }
        return (able.first { $0.selection == current } ?? able.first)?.selection
    }

    /// The next one that way that can be chosen, or the same when there is none.
    public func step(from selection: Selection, _ way: Way) -> Selection {
        guard let row = rows.firstIndex(where: { $0.contains { $0.selection == selection } }),
            let column = rows[row].firstIndex(where: { $0.selection == selection })
        else { return start(at: selection) ?? selection }
        // The Favourites are as wide as all columns.
        let line =
            switch way {
            case .left: Array(rows[row][..<column].reversed())
            case .right: Array(rows[row][(column + 1)...])
            case .up: rows[..<row].reversed().map { $0.count > column ? $0[column] : $0[0] }
            case .down: rows[(row + 1)...].map { $0.count > column ? $0[column] : $0[0] }
            }
        return line.first { $0.count > 0 }?.selection ?? selection
    }

    /// Where Tab leads: through all that can be chosen, and after the last to the first.
    public func next(after selection: Selection, isBackwards: Bool = false) -> Selection {
        let all = isBackwards ? rows.joined().reversed() : Array(rows.joined())
        guard let place = all.firstIndex(where: { $0.selection == selection }) else {
            return start(at: selection) ?? selection
        }
        let line = all[(place + 1)...] + all[..<place]
        return line.first { $0.count > 0 }?.selection ?? selection
    }
}
