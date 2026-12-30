import Testing

@testable import SyntoneKit

/// What the picker offers, and where its keys lead. The cases of the web app:
/// `web/src/listen/grid.test.ts`.
@Suite struct ChoicesTests {
    //              Any  Calm  Steady  Driving
    // Favourites 1
    // Any           3     1      1       1
    // Electronic    2     1      0       1
    // Classical     0     0      0       0
    // Cinematic     1     0      1       0
    private let choices = Choices(
        of: library([
            ("Electronic", "Calm", true), ("Electronic", "Driving", false),
            ("Cinematic", "Steady", false),
        ]))

    private static func library(_ kinds: [(category: String, mood: String, isLiked: Bool)])
        -> Library
    {
        Library(
            categories: ["Electronic", "Classical", "Cinematic"].map { .init(name: $0, hue: 0) },
            moods: ["Calm", "Steady", "Driving"], pulses: [:],
            tracks: kinds.enumerated().map { i, kind in
                Track(
                    id: "\(i)", name: "\(i)", category: kind.category, mood: kind.mood,
                    isLiked: kind.isLiked, length: 60, loudness: nil, tempo: nil, beats: [])
            })
    }

    @Test func favouritesThenAnyAndEachCategoryWithAnyAndEachMood() {
        #expect(
            choices.rows.map { $0.map(\.selection.label) } == [
                ["Favourites"],
                ["Everything", "Calm", "Steady", "Driving"],
                ["Electronic", "Electronic · Calm", "Electronic · Steady", "Electronic · Driving"],
                ["Classical", "Classical · Calm", "Classical · Steady", "Classical · Driving"],
                ["Cinematic", "Cinematic · Calm", "Cinematic · Steady", "Cinematic · Driving"],
            ])
        #expect(
            choices.rows.map { $0.map(\.count) } == [
                [1], [3, 1, 1, 1], [2, 1, 0, 1], [0, 0, 0, 0], [1, 0, 1, 0],
            ])
    }

    private func selection(_ label: String) throws -> Selection {
        try #require(choices.rows.joined().first { $0.selection.label == label }).selection
    }

    @Test(
        arguments: [
            ("Everything", .right, "Calm"),
            ("Calm", .left, "Everything"),
            ("Everything", .left, "Everything"),  // the edge
            ("Driving", .right, "Driving"),
            ("Everything", .up, "Favourites"),
            ("Driving", .up, "Favourites"),
            ("Favourites", .up, "Favourites"),
            ("Favourites", .down, "Everything"),
            ("Favourites", .right, "Favourites"),
            ("Calm", .down, "Electronic · Calm"),
            // Over those without a track.
            ("Electronic · Calm", .right, "Electronic · Driving"),
            ("Electronic", .down, "Cinematic"),
            ("Cinematic · Steady", .up, "Steady"),
            ("Cinematic · Steady", .left, "Cinematic"),
            ("Electronic · Calm", .down, "Electronic · Calm"),  // none further down
            // From one whose last track has just gone.
            ("Classical · Steady", .down, "Cinematic · Steady"),
        ] as [(String, Choices.Way, String)])
    func anArrowGoesToTheNextOneThatHasTracks(from: String, way: Choices.Way, to: String) throws {
        #expect(try choices.step(from: selection(from), way).label == to)
    }

    @Test func eachOneWithTracksIsReachedFromEachOtherByTheArrows() {
        let able = Set(choices.rows.joined().filter { $0.count > 0 }.map(\.selection))
        for from in able {
            var reached: Set = [from]
            var ahead = [from]
            while let at = ahead.popLast() {
                for way in Choices.Way.allCases {
                    let next = choices.step(from: at, way)
                    if reached.insert(next).inserted { ahead.append(next) }
                }
            }
            #expect(reached == able)
        }
    }

    @Test func tabGoesThroughAllThatHaveTracksAndBeginsAgain() throws {
        let able = [
            "Favourites", "Everything", "Calm", "Steady", "Driving", "Electronic",
            "Electronic · Calm", "Electronic · Driving", "Cinematic", "Cinematic · Steady",
        ]
        var at = try selection("Favourites")
        for label in able.dropFirst() + ["Favourites"] {
            at = choices.next(after: at)
            #expect(at.label == label)
        }
        for label in able.reversed() {
            at = choices.next(after: at, isBackwards: true)
            #expect(at.label == label)
        }
        // From one whose last track has just gone.
        let gone = try selection("Classical")
        #expect(choices.next(after: gone).label == "Cinematic")
        #expect(choices.next(after: gone, isBackwards: true).label == "Electronic · Driving")
    }

    @Test func itStartsAtTheCurrentOneAndElseAtTheFirstWithTracks() {
        #expect(
            choices.start(at: .tracks(category: "Cinematic", mood: "Steady"))
                == .tracks(category: "Cinematic", mood: "Steady"))
        #expect(choices.start(at: .tracks(category: "Classical", mood: "Driving")) == .favourites)
        #expect(choices.start(at: .tracks(category: "Polka")) == .favourites)
        let empty = Choices(of: Self.library([]))
        #expect(empty.start(at: .everything) == nil)
        #expect(empty.step(from: .everything, .down) == .everything)
        #expect(empty.next(after: .everything) == .everything)
    }

    /// A category can go while the picker is open.
    @Test func fromOneThatIsNotThereAnyMoreItGoesToTheStart() {
        let gone = Selection.tracks(category: "Polka")
        #expect(choices.step(from: gone, .down) == .favourites)
        #expect(choices.next(after: gone) == .favourites)
        #expect(choices.next(after: gone, isBackwards: true) == .favourites)
    }
}
