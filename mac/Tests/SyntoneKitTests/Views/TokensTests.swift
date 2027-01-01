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
            "bg-3": Tokens.Colour.bg3, "line": Tokens.Colour.line.usual,
            "line-2": Tokens.Colour.line2.usual,
            "text-1": Tokens.Colour.text1, "text-2": Tokens.Colour.text2,
            "text-3": Tokens.Colour.text3, "accent": Tokens.Colour.accent,
            "accent-hi": Tokens.Colour.accentHi, "accent-lo": Tokens.Colour.accentLo,
            "accent-wash": Tokens.Colour.accentWash, "on-accent": Tokens.Colour.onAccent,
            "danger": Tokens.Colour.danger, "ok": Tokens.Colour.ok,
            "glass": Tokens.Colour.glass.usual, "glass-line": Tokens.Colour.glassLine.usual,
        ]
        #expect(colours.mapValues(all) == design.color.mapValues { all($0.value) })
    }

    /// `docs/design/spec.md`, section 3. No colour is new, and an edge can be told from the window and from
    /// a panel: 3 : 1 is what WCAG asks of the edge of a control.
    @Test func withIncreaseContrastATokenGivesWayToOneOfTheDesignThatHasMore() throws {
        var increased = EnvironmentValues()
        increased._colorSchemeContrast = .increased
        let tones: [(Tokens.Tone, String, String)] = [
            (Tokens.Colour.glass, "glass", "bg-0"),
            (Tokens.Colour.glassLine, "glass-line", "text-3"),
            (Tokens.Colour.line, "line", "line-2"), (Tokens.Colour.line2, "line-2", "text-3"),
        ]
        for (tone, name, stronger) in tones {
            let (usual, designed) = try (
                #require(design.color[name]).value, #require(design.color[stronger]).value
            )
            #expect(all(tone.resolve(in: EnvironmentValues())) == all(usual), "\(name)")
            #expect(all(tone.resolve(in: increased)) == all(designed), "\(name)")
            guard name != "glass" else { continue }
            for ground in [Tokens.Colour.bg0, Tokens.Colour.bg1] {
                #expect(contrast(of: tone.resolve(in: increased), on: ground) >= 3, "\(name)")
            }
        }
        #expect(contrast(of: Tokens.Colour.line.usual, on: Tokens.Colour.bg1) < 1.5)
    }

    /// As WCAG counts it, from 1 to 21. Both are solid.
    private func contrast(of colour: Color, on ground: Color) -> Double {
        let light = [colour, ground].map { colour in
            let parts = numbers(colour).map { Double($0) / 255 }.map {
                $0 <= 0.04045 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2] + 0.05
        }
        return light[0] / light[1]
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
            #expect(designed.family == "sans", "\(name)")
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

    /// By itself macOS makes all strokes thicker, by a third here, and the frames have them as the font
    /// does.
    @MainActor @Test func textIsAsThickAsItsFontHasIt() throws {
        TestApplication.begin()
        let size = CGSize(width: 200, height: 40)
        let picture = try #require(
            NSBitmapImageRep(
                bitmapDataPlanes: nil, pixelsWide: 400, pixelsHigh: 80, bitsPerSample: 8,
                samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                bytesPerRow: 1600, bitsPerPixel: 0))
        picture.size = size
        let text = Text("Slow Lantern").font(.system(size: 24)).foregroundStyle(.white)
        let view = NSHostingView(
            rootView: text.frame(width: size.width, height: size.height).background(.black))
        view.frame.size = size
        view.cacheDisplay(in: view.bounds, to: picture)
        let drawn = ink(try #require(picture.bitmapData))

        let context = try #require(
            CGContext(
                data: nil, width: 400, height: 80, bitsPerComponent: 8, bytesPerRow: 1600,
                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(gray: 0, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 400, height: 80))
        context.scaleBy(x: 2, y: 2)
        context.setShouldSmoothFonts(false)
        context.textPosition = CGPoint(x: 20, y: 12)
        let attributes: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 24), .foregroundColor: NSColor.white,
        ]
        let line = NSAttributedString(string: "Slow Lantern", attributes: attributes)
        CTLineDraw(CTLineCreateWithAttributedString(line), context)
        let asInTheFont = ink(try #require(context.data).assumingMemoryBound(to: UInt8.self))

        #expect(abs(drawn / asInTheFont - 1) < 0.05)
    }

    /// Of all that is drawn in 400 × 80 pixels.
    private func ink(_ pixels: UnsafeMutablePointer<UInt8>) -> Double {
        UnsafeBufferPointer(start: pixels, count: 1600 * 80).enumerated()
            .reduce(0) { $1.offset % 4 == 1 ? $0 + Double($1.element) : $0 }
    }
}
