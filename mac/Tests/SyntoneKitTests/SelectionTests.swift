import Testing

@testable import SyntoneKit

/// `docs/selection.test-vector.json`: the numbers that both apps are tested with.
struct SelectionVector: Decodable {
    /// A selection as the page writes it.
    struct Chosen: Decodable {
        let favourites: Bool
        let category, mood: String?
        var selection: Selection {
            favourites ? .favourites : .tracks(category: category, mood: mood)
        }
    }

    /// So many tracks that are alike.
    struct Kind: Decodable {
        let category, mood: String
        let liked: Bool
        let count: Int
    }

    struct Label: Decodable, CustomTestStringConvertible {
        let selection: Chosen
        let label: String
        var testDescription: String { label }
    }

    struct Counts: Decodable, CustomTestStringConvertible {
        struct Count: Decodable {
            let selection: Chosen
            let count: Int
        }
        let name: String
        let tracks: [Kind]
        let selections: [Count]
        var testDescription: String { name }
    }

    struct Instead: Decodable, CustomTestStringConvertible {
        let name: String
        let tracks: [Kind]
        let selection: Chosen
        let offers: [Chosen]
        var testDescription: String { name }
    }

    struct Saved: Decodable, CustomTestStringConvertible {
        let saved, left: Chosen
        var testDescription: String { "\(saved.selection.label), then \(left.selection.label)" }
    }

    let categories, moods: [String]
    let labels: [Label]
    let counts: [Counts]
    let instead: [Instead]
    let saved: [Saved]

    static let page: Self = sharedNumbers("selection")

    func library(_ kinds: [Kind] = []) -> Library {
        let tracks = kinds.enumerated().flatMap { place, kind in
            (0..<kind.count).map {
                Track(
                    id: "\(place) \($0)", name: "", category: kind.category, mood: kind.mood,
                    isLiked: kind.liked, length: 60, loudness: nil)
            }
        }
        return Library(
            categories: categories.map { .init(name: $0, hue: 0) }, moods: moods, pulses: [:],
            tracks: tracks)
    }
}

@Suite struct SelectionTests {
    let page = SelectionVector.page

    @Test(arguments: SelectionVector.page.labels)
    func aSelectionHasItsLabel(given: SelectionVector.Label) {
        #expect(given.selection.selection.label == given.label)
    }

    @Test(arguments: SelectionVector.page.counts)
    func theTracksOfASelectionAreCounted(given: SelectionVector.Counts) {
        let library = page.library(given.tracks)
        for (selection, count) in given.selections.map({ ($0.selection.selection, $0.count) }) {
            #expect(library.count(of: selection) == count, "\(selection.label)")
        }
    }

    @Test(arguments: SelectionVector.page.instead)
    func whenNothingMatchesTheNearestAndTheWiderSelectionAreOffered(
        given: SelectionVector.Instead
    ) {
        let offers = page.library(given.tracks).instead(of: given.selection.selection)
        #expect(offers == given.offers.map(\.selection))
    }

    @Test(arguments: SelectionVector.page.saved)
    func whatIsGoneFallsOutOfASavedSelection(given: SelectionVector.Saved) {
        #expect(page.library().existing(given.saved.selection) == given.left.selection)
    }
}
