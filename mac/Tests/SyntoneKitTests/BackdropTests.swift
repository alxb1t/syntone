import Foundation
import Testing

@testable import SyntoneKit

/// The numbers of `docs/design/background/backdrop.test-vector.json`.
struct BackdropVector: Decodable, CustomTestStringConvertible {
    struct Result: Decodable {
        let fields: [[String: Double]]
        let rings: [Double]
        let ringCentre: [String: Double]
    }

    let id: String
    let hue: Double
    let m: Double
    let result: Result

    var testDescription: String { id }

    static let all: [BackdropVector] = {
        let file = MusicFolder.repository
            .appending(path: "docs/design/background/backdrop.test-vector.json")
        return try! JSONDecoder().decode([BackdropVector].self, from: Data(contentsOf: file))
    }()

    var drawn: Backdrop { Backdrop(track: id, hue: hue, shorterSide: m) }
}

@Suite struct BackdropTests {
    private func numbers(_ field: Backdrop.Field) -> [String: Double] {
        [
            "x": field.x, "y": field.y, "w": field.width, "h": field.height,
            "rot": field.rotation, "L": field.lightness, "C": field.chroma, "H": field.hue,
            "alpha": field.alpha, "tx": field.across.period, "ty": field.down.period,
            "px": field.across.phase, "py": field.down.phase,
        ]
    }

    private func isClose(_ one: [String: Double], _ other: [String: Double]) -> Bool {
        one.keys == other.keys && one.allSatisfy { abs($1 - other[$0]!) <= 1e-9 }
    }

    @Test(arguments: BackdropVector.all)
    func aTrackHasTheNumbersOfTheDesign(vector: BackdropVector) {
        let (drawn, expected) = (vector.drawn, vector.result)

        #expect(drawn.fields.count == expected.fields.count)
        for (field, numbers) in zip(drawn.fields, expected.fields) {
            #expect(isClose(self.numbers(field), numbers))
        }
        #expect(drawn.rings.count == expected.rings.count)
        #expect(zip(drawn.rings, expected.rings).allSatisfy { abs($0 - $1) <= 1e-9 })
        #expect(isClose(["x": drawn.ringCentre.x, "y": drawn.ringCentre.y], expected.ringCentre))
    }

    @Test func withoutATrackThereAreOnlyTheRingsALittleAboveTheMiddle() {
        let drawn = Backdrop(track: nil, hue: 0, shorterSide: 100)

        #expect(drawn.fields.isEmpty)
        #expect(drawn.rings == Backdrop(track: "any", hue: 0, shorterSide: 100).rings)
        #expect(drawn.ringCentre == CGPoint(x: 50, y: 38))
    }

    /// Where the first field of each track is after so many seconds, in % of its own width and height
    /// from where it stands without motion. Chrome told, of the animations of the web app:
    /// `Background.module.css`.
    private static let sways: [String: [(Double, across: Double, down: Double)]] = [
        "Slow Lantern": [
            (0, 5.2739, 3.17716), (60, 4.0418, 5.35016), (100, -1.6752, 0.0653064),
            (1000, -2.4027, 5.99804), (3600, -5.9942, 2.75278),
        ],
        "Glass Harbor": [
            (0, -1.3151, -5.36246), (60, 5.9753, 4.12918), (100, 3.4125, 5.75506),
            (1000, 3.8457, -1.16119), (3600, -3.3658, -5.99243),
        ],
        "Paper Moons": [
            (0, 1.1846, -3.95495), (60, 5.9509, 3.57008), (100, 4.8297, 5.95583),
            (1000, 5.3752, 5.99562), (3600, -3.3019, -1.90678),
        ],
    ]

    @Test(arguments: BackdropVector.all)
    func aFieldSwaysAsInTheWebApp(vector: BackdropVector) throws {
        let field = try #require(vector.drawn.fields.first)
        let size = CGSize(width: 400, height: 700)
        let still = field.centre(in: size)
        #expect(abs(still.x - field.x * 4) < 1e-9 && abs(still.y - field.y * 7) < 1e-9)

        for (seconds, across, down) in try #require(Self.sways[vector.id]) {
            let centre = field.centre(in: size, after: seconds)
            #expect(abs((centre.x - still.x) / field.width * 100 - across) < 1e-4)
            #expect(abs((centre.y - still.y) / field.height * 100 - down) < 1e-4)
        }
    }

    /// The colours of the fields in display P3, which Chrome told too.
    private static let colours: [String: [[Double]]] = [
        "Slow Lantern": [
            [0.130999, 0.248626, 0.40304], [0.101068, 0.222279, 0.427604],
            [0.257762, 0.270143, 0.406255], [0.224369, 0.20862, 0.313498],
            [0.176533, 0.298858, 0.463092],
        ],
        "Glass Harbor": [
            [-0.00964633, 0.313195, 0.217431], [0.0218919, 0.345321, 0.312798],
            [0.0883368, 0.33456, 0.280662], [-0.0289049, 0.291812, 0.397337],
            [-0.0963843, 0.302853, 0.30087],
        ],
        "Paper Moons": [
            [0.344769, 0.133379, 0.0816119], [0.327684, 0.121001, 0.111297],
            [0.278315, 0.178148, 0.226992], [0.332452, 0.19401, 0.106214],
            [0.441056, 0.19759, 0.226694],
        ],
    ]

    @Test(arguments: BackdropVector.all)
    func aFieldHasTheColourThatTheWebAppShows(vector: BackdropVector) throws {
        for (field, expected) in zip(vector.drawn.fields, try #require(Self.colours[vector.id])) {
            let (red, green, blue) = field.displayP3
            for (part, told) in zip([red, green, blue], expected) {
                #expect(abs(part - told) < 1e-4)
            }
        }
    }
}
