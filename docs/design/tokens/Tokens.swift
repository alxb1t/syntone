// syntone design tokens for the Mac app. Mirrors tokens.css and tokens.json:
// if a value changes, change it in all three.
// Not compiled as part of the design handoff: treat as a starting point and adjust to the project.

import SwiftUI

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

enum FM {
    enum Colour {
        static let bg0 = Color(hex: 0x14110F)        // ground, window
        static let bg1 = Color(hex: 0x1C1816)        // panel, card
        static let bg2 = Color(hex: 0x272220)        // control at rest, dialog
        static let bg3 = Color(hex: 0x332D2A)        // hover and pressed fill
        static let line = Color(hex: 0x3A332F)       // hairline, decorative only
        static let line2 = Color(hex: 0x736960)      // control edge
        static let text1 = Color(hex: 0xF2ECE4)      // primary
        static let text2 = Color(hex: 0xC9BFB4)      // secondary
        static let text3 = Color(hex: 0xA1968B)      // tertiary; never on the drawn background
        static let accent = Color(hex: 0xF0A73C)     // on, selected, focus
        static let accentHi = Color(hex: 0xF7B95C)   // accent, hover
        static let accentLo = Color(hex: 0xD48F2A)   // accent, pressed
        static let accentWash = Color(hex: 0xF0A73C, opacity: 0.16) // selected fill
        static let onAccent = Color(hex: 0x1A1410)   // text on accent
        static let danger = Color(hex: 0xF08A7A)     // failed, remove
        static let ok = Color(hex: 0x9CC9A0)         // released, done
        static let glass = Color(hex: 0x14110F, opacity: 0.5)       // over .ultraThinMaterial, dark
        static let glassLine = Color(hex: 0xF2ECE4, opacity: 0.16)
        static let scrim = Color(hex: 0x14110F, opacity: 0.4)       // over the drawn background
        static let scrimPicker = Color(hex: 0x14110F, opacity: 0.68)
        static let ring = Color(hex: 0xF2ECE4, opacity: 0.06)       // background rings
    }

    enum Space {
        static let s1: CGFloat = 4
        static let s2: CGFloat = 8
        static let s3: CGFloat = 12
        static let s4: CGFloat = 16
        static let s5: CGFloat = 24   // window padding
        static let s6: CGFloat = 32
        static let s7: CGFloat = 48
        static let s8: CGFloat = 64
    }

    enum Radius {
        static let r1: CGFloat = 6    // small control
        static let r2: CGFloat = 8    // segment, picker cell
        static let r3: CGFloat = 10   // button, card
        static let r4: CGFloat = 16   // panel, dialog
    }

    enum Height {
        static let chip: CGFloat = 24
        static let small: CGFloat = 28
        static let field: CGFloat = 32
        static let button: CGFloat = 44
        static let skip: CGFloat = 48
        static let play: CGFloat = 72
    }

    enum Window {
        static let width: CGFloat = 400
        static let height: CGFloat = 700
    }

    enum Motion {
        static let fadeState: Double = 1.2   // play/pause and other state changes
        static let fadeTrack: Double = 4     // cross-fade between tracks
    }

    enum CategoryHue {
        static let electronic: Double = 200
        static let classical: Double = 25
        static let cinematic: Double = 285
        static let next: [Double] = [150, 330, 240, 110, 0]
    }

    enum Typeface {
        // SF Pro; numbers always tabular.
        static let clock = Font.system(size: 88, weight: .thin).monospacedDigit()      // 88/88, tracking -2%; 76 at 10 h or more
        static let title = Font.system(size: 22, weight: .semibold)                    // 22/28, tracking -1%
        static let control = Font.system(size: 15, weight: .semibold)                  // 15/20
        static let body = Font.system(size: 14, weight: .regular)                      // 14/22
        static let bodySmall = Font.system(size: 13, weight: .regular)                 // 13/20
        static let label = Font.system(size: 12, weight: .medium)                      // 12/16
        static let wordmark = Font.system(size: 12, weight: .medium, design: .monospaced)
    }
}
