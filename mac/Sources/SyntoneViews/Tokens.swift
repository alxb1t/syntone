import SwiftUI

/// The numbers of the design, by the names that they have there: `docs/design/tokens/tokens.json`. A
/// test holds them to it.
enum Tokens {
    enum Colour {
        /// Ground, window.
        static let bg0 = hex(0x14110F)
        /// Panel, card.
        static let bg1 = hex(0x1C1816)
        /// Control at rest, dialog.
        static let bg2 = hex(0x272220)
        /// Hover and pressed fill.
        static let bg3 = hex(0x332D2A)
        /// Hairline, decorative only.
        static let line = Tone(hex(0x3A332F), withMoreContrast: line2.usual)
        /// Control edge on a solid ground.
        static let line2 = Tone(hex(0x736960), withMoreContrast: text3)
        static let text1 = hex(0xF2ECE4)
        static let text2 = hex(0xC9BFB4)
        /// Never on the drawn background.
        static let text3 = hex(0xA1968B)
        /// On, selected, focus. It has no other use.
        static let accent = hex(0xF0A73C)
        static let accentHi = hex(0xF7B95C)
        static let accentLo = hex(0xD48F2A)
        static let accentWash = accent.opacity(0.16)
        static let onAccent = hex(0x1A1410)
        /// Failed, remove.
        static let danger = hex(0xF08A7A)
        static let ok = hex(0x9CC9A0)
        /// Over `.ultraThinMaterial`, for what stands on the drawn background. With more contrast nothing
        /// shines through it.
        static let glass = Tone(bg0.opacity(0.5), withMoreContrast: bg0)
        static let glassLine = Tone(text1.opacity(0.16), withMoreContrast: text3)

        private static func hex(_ value: Int) -> Color {
            let part = { (shift: Int) in Double(value >> shift & 255) / 255 }
            return Color(.sRGB, red: part(16), green: part(8), blue: part(0))
        }
    }

    /// A colour, and the one that takes its place while macOS has Increase Contrast: a token of the design
    /// with more contrast, and never a new colour. `docs/design/spec.md`, section 3, has the list.
    struct Tone: ShapeStyle, Equatable {
        let usual: Color
        let withMoreContrast: Color

        /// Without a second one it is the same in both.
        init(_ usual: Color, withMoreContrast: Color? = nil) {
            (self.usual, self.withMoreContrast) = (usual, withMoreContrast ?? usual)
        }

        func resolve(in environment: EnvironmentValues) -> Color {
            shown(with: environment.colorSchemeContrast)
        }

        /// For what is not drawn by SwiftUI.
        func shown(with contrast: ColorSchemeContrast) -> Color {
            contrast == .increased ? withMoreContrast : usual
        }
    }

    /// How much is left of what cannot be pressed.
    enum Dimmed {
        static let off = 0.4

        /// With Increase Contrast it loses half as much.
        static func shown(_ share: Double, with contrast: ColorSchemeContrast) -> Double {
            contrast == .increased ? (1 + share) / 2 : share
        }
    }

    enum Space {
        static let s1 = 4.0
        static let s2 = 8.0
        static let s3 = 12.0
        static let s4 = 16.0
        /// The padding of the window.
        static let s5 = 24.0
        static let s6 = 32.0
        static let s7 = 48.0
        static let s8 = 64.0
    }

    enum Radius {
        /// Small controls.
        static let r1 = 6.0
        /// Segments and picker cells.
        static let r2 = 8.0
        /// Buttons and cards.
        static let r3 = 10.0
        /// Panels and dialogs.
        static let r4 = 16.0
    }

    enum Height {
        static let chip = 24.0
        static let small = 28.0
        static let field = 32.0
        static let button = 44.0
        static let skip = 48.0
        static let play = 72.0
    }

    /// In seconds.
    enum Motion {
        /// Play, pause and other changes of state.
        static let fadeState = 1.2
        /// From the end of a track into the next one.
        static let fadeTrack = 4.0
    }

    /// The type, in SF Pro. All numbers have figures of one width.
    struct TextStyle {
        let size: Double
        /// From one line to the next.
        let line: Double
        /// As CSS counts it.
        let weight: Int
        /// In parts of the size.
        var tracking = 0.0

        static let clock = TextStyle(size: 88, line: 88, weight: 200, tracking: -0.02)
        static let title = TextStyle(size: 22, line: 28, weight: 600, tracking: -0.01)
        static let control = TextStyle(size: 15, line: 20, weight: 600)
        static let body = TextStyle(size: 14, line: 22, weight: 400)
        static let bodySmall = TextStyle(size: 13, line: 20, weight: 400)
        static let label = TextStyle(size: 12, line: 16, weight: 500)

        /// The same in another size or weight, where the design says so.
        func with(
            size: Double? = nil, line: Double? = nil, weight: Int? = nil, tracking: Double? = nil
        )
            -> TextStyle
        {
            TextStyle(
                size: size ?? self.size, line: line ?? self.line, weight: weight ?? self.weight,
                tracking: tracking ?? self.tracking)
        }

        var font: Font { .system(size: size, weight: Self.weights[weight]!.0).monospacedDigit() }

        /// So much is `line` higher than the lines that the font makes by itself.
        @MainActor var leading: Double {
            let font = NSFont.systemFont(ofSize: size, weight: Self.weights[weight]!.1)
            return line - NSLayoutManager().defaultLineHeight(for: font)
        }

        private static let weights: [Int: (Font.Weight, NSFont.Weight)] = [
            200: (.thin, .thin), 400: (.regular, .regular), 500: (.medium, .medium),
            600: (.semibold, .semibold),
        ]
    }
}

extension NSApplication {
    /// By itself macOS draws all strokes a little thicker than the font has them, which it calls smoothing.
    /// The design is drawn without that. It holds for this app alone, and has to be said before there is an
    /// `NSApplication.shared`: that asks once.
    public static func drawTextAsDesigned() {
        UserDefaults.standard.register(defaults: ["AppleFontSmoothing": 0])
    }
}

extension View {
    /// Half of what a line is higher goes above the text and half below, as in CSS.
    func style(_ style: Tokens.TextStyle) -> some View {
        font(style.font)
            .tracking(style.size * style.tracking)
            .lineSpacing(style.leading)
            .padding(.vertical, style.leading / 2)
    }
}
