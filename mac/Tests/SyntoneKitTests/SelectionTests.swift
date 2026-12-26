import Testing

@testable import SyntoneKit

/// The cases of the web app: `web/src/player/selection.test.ts`.
@Suite struct SelectionTests {
    /// So many tracks of each kind, such as `Classical Calm`.
    private func library(_ counts: KeyValuePairs<String, Int> = [:]) -> Library {
        let tracks = counts.flatMap { kind, count in
            let words = kind.split(separator: " ").map(String.init)
            return (0..<count).map { track("\(kind) \($0)", words[0], words[1]) }
        }
        return Library(
            categories: ["Electronic", "Classical", "Cinematic"].map { .init(name: $0, hue: 0) },
            moods: ["Calm", "Steady", "Driving"], tracks: tracks)
    }

    private func track(
        _ id: String, _ category: String, _ mood: String, isLiked: Bool = false
    ) -> Track {
        Track(
            id: id, name: id, category: category, mood: mood, isLiked: isLiked, length: 60,
            loudness: nil, tempo: nil, beats: [])
    }

    @Test(
        arguments: [
            (.everything, true),
            (.tracks(category: "Cinematic"), true),
            (.tracks(category: "Classical"), false),
            (.tracks(mood: "Calm"), true),
            (.tracks(mood: "Driving"), false),
            (.tracks(category: "Cinematic", mood: "Calm"), true),
            (.tracks(category: "Cinematic", mood: "Driving"), false),
            (.tracks(category: "Classical", mood: "Calm"), false),
            (.favourites, false),
        ] as [(Selection, Bool)])
    func aCalmCinematicTrackIsInASelectionOrNot(selection: Selection, isIn: Bool) {
        #expect(selection.contains(track("a", "Cinematic", "Calm")) == isIn)
    }

    @Test func aLikedTrackIsOneOfTheFavourites() {
        #expect(Selection.favourites.contains(track("a", "Cinematic", "Calm", isLiked: true)))
    }

    @Test(
        arguments: [
            (.everything, "Everything"),
            (.tracks(category: "Cinematic"), "Cinematic"),
            (.tracks(mood: "Calm"), "Calm"),
            (.tracks(category: "Cinematic", mood: "Calm"), "Cinematic · Calm"),
            (.favourites, "Favourites"),
        ] as [(Selection, String)])
    func aSelectionHasALabel(selection: Selection, label: String) {
        #expect(selection.label == label)
    }

    @Test func theTracksOfASelectionAreCounted() {
        let library = library(["Classical Calm": 1, "Cinematic Calm": 2])
        #expect(library.count(of: .everything) == 3)
        #expect(library.count(of: .tracks(category: "Classical")) == 1)
        #expect(library.count(of: .favourites) == 0)
    }

    @Test(
        arguments: [
            // The nearest mood of the category, then the category alone.
            (
                .tracks(category: "Classical", mood: "Driving"),
                ["Classical Calm": 5, "Classical Steady": 4], ["Classical · Steady", "Classical"]
            ),
            (
                .tracks(category: "Classical", mood: "Driving"), ["Classical Calm": 5],
                ["Classical · Calm", "Classical"]
            ),
            (
                .tracks(category: "Classical", mood: "Calm"),
                ["Classical Driving": 1, "Electronic Calm": 1],
                ["Classical · Driving", "Classical"]
            ),
            // The calmer one on a tie.
            (
                .tracks(category: "Classical", mood: "Steady"),
                ["Classical Driving": 9, "Classical Calm": 1], ["Classical · Calm", "Classical"]
            ),
            // The category has none at all: the mood without it.
            (
                .tracks(category: "Classical", mood: "Calm"),
                ["Electronic Calm": 1, "Electronic Driving": 1], ["Calm", "Everything"]
            ),
            // And nor has the mood: only the wider one is left.
            (
                .tracks(category: "Classical", mood: "Calm"), ["Electronic Driving": 1],
                ["Everything"]
            ),
            (.tracks(category: "Classical"), ["Electronic Driving": 1], ["Everything"]),
            // Without a category it is the nearest mood too.
            (
                .tracks(mood: "Calm"), ["Electronic Driving": 1, "Classical Steady": 1],
                ["Steady", "Everything"]
            ),
            (.favourites, ["Electronic Driving": 1], ["Everything"]),
            (.everything, [:], []),
        ] as [(Selection, KeyValuePairs<String, Int>, [String])])
    func whenNothingMatchesTheNearestAndTheWiderSelectionAreOffered(
        empty: Selection, counts: KeyValuePairs<String, Int>, offers: [String]
    ) {
        #expect(library(counts).instead(of: empty).map(\.label) == offers)
    }

    @Test(
        arguments: [
            (.tracks(category: "Cinematic", mood: "Calm"), "Cinematic · Calm"),
            (.tracks(category: "Polka", mood: "Calm"), "Calm"),
            (.tracks(category: "Cinematic", mood: "Angry"), "Cinematic"),
            (.tracks(category: "Polka"), "Everything"),
            (.favourites, "Favourites"),
        ] as [(Selection, String)])
    func whatIsGoneFallsOutOfASavedSelection(saved: Selection, left: String) {
        #expect(library().existing(saved).label == left)
    }

    @Test func thePickerHasEachSelectionInTheOrderOfTheLibrary() {
        #expect(
            library().selections.map(\.label) == [
                "Favourites", "Everything", "Calm", "Steady", "Driving",
                "Electronic", "Electronic · Calm", "Electronic · Steady", "Electronic · Driving",
                "Classical", "Classical · Calm", "Classical · Steady", "Classical · Driving",
                "Cinematic", "Cinematic · Calm", "Cinematic · Steady", "Cinematic · Driving",
            ])
    }
}
