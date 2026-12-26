import CoreGraphics
import Foundation

/// The drawn picture of a track, as numbers: `docs/design/spec.md`, section 7. The same track has the
/// same picture in the web app, whose rule is `web/src/background/backdrop.ts`.
public struct Backdrop: Equatable, Sendable {
    /// A soft ellipse.
    public struct Field: Equatable, Sendable {
        /// Its centre while nothing moves, in % of the width and the height of what is drawn on.
        public let x, y: Double
        /// In the unit of `shorterSide`.
        public let width, height: Double
        /// In degrees, clockwise.
        public let rotation: Double
        /// Its colour, in OKLCH. The hue is in degrees and may be negative.
        public let lightness, chroma, hue: Double
        /// In the middle. It falls to 0 at the edge.
        public let alpha: Double
        /// It moves on both ways at once, and independently.
        public let across, down: Sway
    }

    /// There and back, without an end.
    public struct Sway: Equatable, Sendable {
        /// The seconds that one way takes.
        public let period: Double
        /// How far into the first way it starts, 0 to 1.
        public let phase: Double
    }

    /// In the order in which they are drawn. None without a track.
    public let fields: [Field]
    /// Their diameters, in the unit of `shorterSide`.
    public let rings: [Double]
    /// In %, as the centre of a field.
    public let ringCentre: CGPoint

    /// `track` is the `id` of one, `hue` that of its category, and `shorterSide` the one of what is
    /// drawn on.
    public init(track: String?, hue: Double, shorterSide: Double) {
        fields = track.map { Self.fields(of: $0, hue: hue, shorterSide: shorterSide) } ?? []
        rings = (0..<7).map { (0.36 + 0.22 * Double($0)) * shorterSide }
        ringCentre = fields.first.map { CGPoint(x: $0.x, y: $0.y) } ?? CGPoint(x: 50, y: 38)
    }

    private static func fields(of track: String, hue: Double, shorterSide: Double) -> [Field] {
        var chance = Chance(seed: hash(of: track))
        return (0..<5).map { _ in
            // The order of the draws is part of the rule.
            let x = chance.next(-10, 110)
            let y = chance.next(-5, 105)
            let width = chance.next(0.7, 1.5) * shorterSide
            let height = width * chance.next(0.6, 1)
            let rotation = chance.next(0, 180)
            let lightness = chance.next(0.3, 0.42)
            let chroma = chance.next(0.05, 0.11)
            let hue = hue + chance.next(-35, 35)
            let alpha = chance.next(0.6, 0.9)
            let (periodAcross, periodDown) = (chance.next(90, 180), chance.next(90, 180))
            let (phaseAcross, phaseDown) = (chance.next(0, 1), chance.next(0, 1))
            return Field(
                x: x, y: y, width: width, height: height, rotation: rotation,
                lightness: lightness, chroma: chroma, hue: hue, alpha: alpha,
                across: Sway(period: periodAcross, phase: phaseAcross),
                down: Sway(period: periodDown, phase: phaseDown))
        }
    }

    /// FNV-1a, 32 bits, over the UTF-16 code units.
    private static func hash(of text: String) -> UInt32 {
        text.utf16.reduce(2_166_136_261) { ($0 ^ UInt32($1)) &* 16_777_619 }
    }

    /// mulberry32: the same for the same seed.
    private struct Chance {
        private var state: UInt32

        init(seed: UInt32) { state = seed }

        /// From `low` to under `high`.
        mutating func next(_ low: Double, _ high: Double) -> Double {
            state &+= 0x6D2B_79F5
            var t = (state ^ (state >> 15)) &* (1 | state)
            t = (t &+ (t ^ (t >> 7)) &* (61 | t)) ^ t
            return low + (high - low) * (Double(t ^ (t >> 14)) / 4_294_967_296)
        }
    }
}

extension Backdrop.Field {
    /// Where its centre is on an area of this size after so many seconds of motion, of which those
    /// while the music is paused are none. Without a time it is where it stands with Reduce Motion.
    public func centre(in size: CGSize, after seconds: Double? = nil) -> CGPoint {
        var centre = CGPoint(x: x / 100 * size.width, y: y / 100 * size.height)
        if let seconds {
            centre.x += across.share(after: seconds) * width
            centre.y += down.share(after: seconds) * height
        }
        return centre
    }

    /// Its colour in display P3. What lies outside of that is below 0 or above 1.
    public var displayP3: (red: Double, green: Double, blue: Double) {
        let angle = hue * .pi / 180
        let (a, b) = (chroma * cos(angle), chroma * sin(angle))
        // Oklab to the three kinds of cones, by https://bottosson.github.io/posts/oklab.
        let l = pow(lightness + 0.396_337_777_4 * a + 0.215_803_757_3 * b, 3)
        let m = pow(lightness - 0.105_561_345_8 * a - 0.063_854_172_8 * b, 3)
        let s = pow(lightness - 0.089_484_177_5 * a - 1.291_485_548 * b, 3)
        // Those to sRGB, both without its curve.
        let red = 4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s
        let green = -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s
        let blue = -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s
        // And that to display P3, which has the same curve.
        return (
            Self.curved(0.822_461_969 * red + 0.177_538_031 * green),
            Self.curved(0.033_194_199 * red + 0.966_805_801 * green),
            Self.curved(0.017_082_631 * red + 0.072_397_44 * green + 0.910_519_929 * blue)
        )
    }

    private static func curved(_ light: Double) -> Double {
        let size = abs(light)
        let part = size <= 0.003_130_8 ? 12.92 * size : 1.055 * pow(size, 1 / 2.4) - 0.055
        return light < 0 ? -part : part
    }
}

extension Backdrop.Sway {
    /// So far it is from the middle, as a share of the size of the field: 6% on each side.
    func share(after seconds: Double) -> Double {
        let ways = phase + seconds / period
        let way = ways.rounded(.down)
        let isBack = way.truncatingRemainder(dividingBy: 2) == 1
        let part = ways - way
        return 0.06 * (2 * Self.eased(isBack ? 1 - part : part) - 1)
    }

    /// `ease-in-out` of CSS: the curve of Bézier with the points (0.42, 0) and (0.58, 1).
    private static func eased(_ time: Double) -> Double {
        // The time of a point rises with `t`, so halves close in on the one that is looked for.
        var (low, high) = (0.0, 1.0)
        while high - low > 1e-9 {
            let t = (low + high) / 2
            if t * (1.26 + t * (0.52 * t - 0.78)) < time { low = t } else { high = t }
        }
        return low * low * (3 - 2 * low)
    }
}
