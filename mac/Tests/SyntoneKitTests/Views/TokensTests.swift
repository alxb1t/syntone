import Foundation
import SwiftUI
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The numbers of `docs/design/tokens/tokens.json`, which both apps have.
private struct DesignTokens: Decodable {
    struct Colour: Decodable { let value: String }
    struct Style: Decodable {
        let size, line, weight: Double
        let tracking: Double?
        let family: String
    }
    struct Motion: Decodable { let fadeStateSeconds, fadeTrackSeconds: Double }
    struct Background: Decodable { let scrimAlpha, scrimAlphaPickerOpen: Double }

    let color: [String: Colour]
    let type: [String: Style]
    let space, radius, height: [String: Double]
    let motion: Motion
    let background: Background

    static let read: DesignTokens = {
        let file = MusicFolder.repository.appending(path: "docs/design/tokens/tokens.json")
        return try! JSONDecoder().decode(DesignTokens.self, from: Data(contentsOf: file))
    }()
}

@Suite struct TokensTests {
    private let design = DesignTokens.read

    /// Red, green, blue from 0 to 255, and the opacity in hundredths.
    private func all(_ colour: Color) -> [Int] {
        numbers(colour) + [Int((colour.resolve(in: EnvironmentValues()).opacity * 100).rounded())]
    }

    /// The same of `#14110F` or `rgba(240,167,60,.16)`.
    private func all(_ text: String) -> [Int] {
        if text.hasPrefix("#") {
            let all = Int(text.dropFirst(), radix: 16)!
            return [all >> 16, all >> 8 & 255, all & 255, 100]
        }
        let parts = text.trimmingCharacters(in: .letters.union(["(", ")"])).split(separator: ",")
            .map { Double($0)! }
        return parts[..<3].map { Int($0) } + [Int((parts[3] * 100).rounded())]
    }

    @Test func theColoursAreThoseOfTheDesign() {
        let colours: [String: Color] = [
            "bg-0": Tokens.Colour.bg0, "bg-1": Tokens.Colour.bg1, "bg-2": Tokens.Colour.bg2,
            "bg-3": Tokens.Colour.bg3, "line": Tokens.Colour.line, "line-2": Tokens.Colour.line2,
            "text-1": Tokens.Colour.text1, "text-2": Tokens.Colour.text2,
            "text-3": Tokens.Colour.text3, "accent": Tokens.Colour.accent,
            "accent-hi": Tokens.Colour.accentHi, "accent-lo": Tokens.Colour.accentLo,
            "accent-wash": Tokens.Colour.accentWash, "on-accent": Tokens.Colour.onAccent,
            "danger": Tokens.Colour.danger, "ok": Tokens.Colour.ok, "glass": Tokens.Colour.glass,
            "glass-line": Tokens.Colour.glassLine,
        ]
        #expect(colours.mapValues(all) == design.color.mapValues { all($0.value) })
    }

    /// But for the figures and captions that only the web app has.
    @Test func theTypeIsThatOfTheDesign() throws {
        let styles: [String: Tokens.TextStyle] = [
            "clock": .clock, "title": .title, "control": .control, "body": .body,
            "body-s": .bodySmall, "label": .label,
        ]
        for (name, style) in styles {
            let designed = try #require(design.type[name])
            #expect(style.size == designed.size, "\(name)")
            #expect(style.line == designed.line, "\(name)")
            #expect(style.weight == Int(designed.weight), "\(name)")
            #expect(style.tracking == designed.tracking ?? 0, "\(name)")
            #expect(!style.isMono && designed.family == "sans", "\(name)")
        }
    }

    @Test func theMeasuresAndTheFadesAreThoseOfTheDesign() {
        #expect(
            design.space == [
                "s-1": Tokens.Space.s1, "s-2": Tokens.Space.s2, "s-3": Tokens.Space.s3,
                "s-4": Tokens.Space.s4, "s-5": Tokens.Space.s5, "s-6": Tokens.Space.s6,
                "s-7": Tokens.Space.s7, "s-8": Tokens.Space.s8,
            ])
        #expect(
            design.radius.filter { $0.key != "r-pill" } == [
                "r-1": Tokens.Radius.r1, "r-2": Tokens.Radius.r2, "r-3": Tokens.Radius.r3,
                "r-4": Tokens.Radius.r4,
            ])
        #expect(
            design.height == [
                "chip": Tokens.Height.chip, "small": Tokens.Height.small,
                "field": Tokens.Height.field, "button": Tokens.Height.button,
                "skip": Tokens.Height.skip, "play": Tokens.Height.play,
            ])
        #expect(design.motion.fadeStateSeconds == Tokens.Motion.fadeState)
        #expect(design.motion.fadeStateSeconds == Scenery.fadeOfState)
        #expect(design.background.scrimAlpha == Scenery.scrim)
        #expect(design.background.scrimAlphaPickerOpen == Scenery.scrimUnderPicker)
        #expect(design.motion.fadeTrackSeconds == Tokens.Motion.fadeTrack)
    }
}
