import AppKit
import Metal
import QuartzCore
import SwiftUI
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The colours that the web app shows, on a screen of Display P3: `make background-colours`.
struct WebPicture: Decodable, CustomTestStringConvertible {
    struct Spot: Decodable {
        let x, y: Double
        let colour: [Int]

        init(from decoder: any Decoder) throws {
            var spot = try decoder.unkeyedContainer()
            (x, y) = try (spot.decode(Double.self), spot.decode(Double.self))
            let value = try Int(spot.decode(String.self), radix: 16)!
            colour = [16, 8, 0].map { value >> $0 & 255 }
        }
    }

    let track: String?
    let hue: Double
    let state: String
    let seconds: Double
    let spots: [Spot]

    var testDescription: String { "\(track ?? "none"), \(state), after \(seconds) s" }

    static let all: [WebPicture] = {
        let file = MusicFolder.repository
            .appending(path: "docs/design/background/backdrop.colours.json")
        return try! JSONDecoder().decode([WebPicture].self, from: Data(contentsOf: file))
    }()

    /// The Mac app's, in the same state and at the same moment.
    var frame: Scenery.Frame {
        var state = Scenery.State(track: track, hue: hue, fade: 1)
        var scenery = Scenery(state, at: .zero)
        _ = scenery.frame(at: .seconds(seconds))
        (state.isPaused, state.isPickerOpen) = (self.state == "paused", self.state == "picker")
        scenery.show(state, at: .seconds(seconds))
        // The fades of the states end, and the motion stays where it is.
        var still = scenery.frame(at: .seconds(seconds) + .seconds(2))
        still = Scenery.Frame(
            pictures: still.pictures.map {
                .init(
                    id: $0.id, track: $0.track, hue: $0.hue, seconds: seconds, opacity: $0.opacity)
            }, light: still.light, scrim: still.scrim)
        return still
    }
}

@MainActor @Suite struct BackdropLayerTests {
    /// How far apart they may be, in 255 parts of red, of green and of blue. Each app rounds to whole ones, some of
    /// them after each of the seven layers of a spot, so they can differ by one or two and nobody sees that.
    private let distance = 2

    @Test(arguments: WebPicture.all)
    func aTrackHasThePictureOfTheWebApp(web: WebPicture) throws {
        let layer = BackdropLayer()
        layer.frame = CGRect(x: 0, y: 0, width: 400, height: 700)
        layer.draw(web.frame)
        let screen = try Screen(layer)
        var furthest = 0
        for spot in web.spots {
            let colour = screen.colour(spot.x, spot.y)
            furthest = max(furthest, zip(colour, spot.colour).map { abs($0 - $1) }.max()!)
        }
        #expect(furthest <= distance)
    }

    @Test func inAnotherSizeItIsDrawnAnew() throws {
        let web = try #require(WebPicture.all.first)
        let layer = BackdropLayer()
        layer.frame = CGRect(x: 0, y: 0, width: 100, height: 100)
        layer.draw(web.frame)
        layer.frame = CGRect(x: 0, y: 0, width: 400, height: 700)
        layer.draw(web.frame)
        let screen = try Screen(layer)
        for spot in web.spots {
            let colour = screen.colour(spot.x, spot.y)
            #expect(zip(colour, spot.colour).allSatisfy { abs($0 - $1) <= distance })
        }
    }

    /// Two pictures at once: what is between them is as much of each as is told.
    @Test func duringAFadeItIsBetweenTheTwoPictures() throws {
        func colours(_ frame: Scenery.Frame) throws -> [[Int]] {
            let layer = BackdropLayer()
            layer.frame = CGRect(x: 0, y: 0, width: 400, height: 700)
            layer.draw(frame)
            let screen = try Screen(layer)
            return [(60, 300), (200, 100), (330, 640)].map { screen.colour($0, $1) }
        }
        let one = Scenery.State(track: "Glass Harbor", hue: 200, fade: 4, reducesMotion: true)
        let other = Scenery.State(track: "Paper Moons", hue: 25, fade: 4, reducesMotion: true)
        func still(_ state: Scenery.State) -> Scenery.Frame {
            var scenery = Scenery(state, at: .zero)
            return scenery.frame(at: .zero)
        }
        let (from, to) = (still(one), still(other))
        let half = Scenery.Frame(
            pictures: [
                from.pictures[0],
                .init(id: 2, track: other.track, hue: other.hue, seconds: nil, opacity: 0.5),
            ], light: from.light, scrim: from.scrim)
        let (before, after, between) = try (colours(from), colours(to), colours(half))
        #expect(before != after)
        for ((a, b), c) in zip(zip(before, after), between) {
            for i in 0..<3 { #expect(abs(Double(a[i] + b[i]) / 2 - Double(c[i])) <= 2) }
        }
    }

    /// The numbers are those of `docs/design/spec.md`, section 7. Of all colours that a field may have the brightest
    /// lies five times over itself, each time by its middle, and a ring over that.
    @Test func textCanBeReadOnTheBrightestPictureThatThereMayBe() throws {
        let scenery = Scenery(.init(track: "any", hue: 0, fade: 1), at: .zero)
        let brightest = try (0..<360).flatMap { hue in
            try [0.05, 0.11].map { chroma in
                let field = Backdrop.Field(
                    x: 0, y: 0, width: 1, height: 1, rotation: 0, lightness: 0.42, chroma: chroma,
                    hue: Double(hue), alpha: 0.9, across: .init(period: 1, phase: 0),
                    down: .init(period: 1, phase: 0))
                let (red, green, blue) = field.displayP3
                let colour = SIMD3(red, green, blue).clamped(lowerBound: .zero, upperBound: .one)
                var picture = try inP3(Tokens.Colour.bg0)
                for _ in 0..<5 { picture = colour * 0.9 + picture * 0.1 }
                picture = try inP3(Tokens.Colour.text1) * 0.06 + picture * 0.94
                var scenery = scenery
                let scrim = scenery.frame(at: .zero).scrim
                return light(try inP3(Tokens.Colour.bg0) * scrim + picture * (1 - scrim))
            }
        }.max()!
        let texts = [
            (Tokens.Colour.text1, 8.4), (Tokens.Colour.text2, 5.4), (Tokens.Colour.accent, 4.8),
        ]
        for (text, contrast) in texts {
            let held = try (light(inP3(text)) + 0.05) / (brightest + 0.05)
            #expect(held >= contrast)
        }
    }

    private func inP3(_ colour: Color) throws -> SIMD3<Double> {
        let space = try #require(CGColorSpace(name: CGColorSpace.displayP3))
        let parts = try #require(
            colour.resolve(in: EnvironmentValues()).cgColor
                .converted(to: space, intent: .relativeColorimetric, options: nil)?.components)
        return SIMD3(parts[0], parts[1], parts[2])
    }

    /// The luminance that WCAG counts with, of a colour in Display P3.
    private func light(_ colour: SIMD3<Double>) -> Double {
        let parts = [colour.x, colour.y, colour.z].map {
            $0 <= 0.040_45 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4)
        }
        return 0.228_975 * parts[0] + 0.691_739 * parts[1] + 0.079_287 * parts[2]
    }
}

/// What Core Animation makes of a layer on a screen of Display P3 with 2 pixels to a point. That is not what
/// `cacheDisplay` gives, for Core Graphics draws that.
@MainActor struct Screen {
    private let pixels: [UInt8]
    private let width: Int

    init(_ layer: CALayer, at time: CFTimeInterval = CACurrentMediaTime()) throws {
        let (width, height) = (Int(layer.bounds.width) * 2, Int(layer.bounds.height) * 2)
        let device = try #require(MTLCreateSystemDefaultDevice())
        let form = MTLTextureDescriptor.texture2DDescriptor(
            pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
        form.usage = [.renderTarget, .shaderRead]
        form.storageMode = .shared
        let texture = try #require(device.makeTexture(descriptor: form))
        let queue = try #require(device.makeCommandQueue())
        let renderer = CARenderer(
            mtlTexture: texture,
            options: [
                kCARendererColorSpace: CGColorSpace(name: CGColorSpace.displayP3)!,
                kCARendererMetalCommandQueue: queue,
            ])
        let root = CALayer()
        root.frame = CGRect(x: 0, y: 0, width: width, height: height)
        layer.position = CGPoint(x: width / 2, y: height / 2)
        layer.setAffineTransform(CGAffineTransform(scaleX: 2, y: 2))
        layer.isGeometryFlipped = true  // as its view has it
        root.addSublayer(layer)
        renderer.layer = root
        renderer.bounds = root.frame
        CATransaction.flush()
        renderer.beginFrame(atTime: time, timeStamp: nil)
        renderer.addUpdate(renderer.bounds)
        renderer.render()
        renderer.endFrame()
        let buffer = try #require(queue.makeCommandBuffer())
        buffer.commit()
        buffer.waitUntilCompleted()
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        texture.getBytes(
            &pixels, bytesPerRow: width * 4,
            from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
        (self.pixels, self.width) = (pixels, width)
    }

    /// Of a point from the top left corner: red, green and blue, from 0 to 255.
    func colour(_ x: Double, _ y: Double) -> [Int] {
        // Its first line is the lowest.
        let line = pixels.count / 4 / width - 1 - Int(y * 2)
        let at = (line * width + Int(x * 2)) * 4
        return [2, 1, 0].map { Int(pixels[at + $0]) }
    }
}
