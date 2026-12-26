import QuartzCore
import SwiftUI
import SyntoneKit

/// Draws the background of a moment: `docs/design/spec.md`, section 7. It is made of layers, whose places and
/// colours are set while the window server does the drawing, for that costs the app nearly nothing. Its places are
/// counted from the top left corner, so it wants to be in a view that is flipped.
final class BackdropLayer: CALayer {
    private var drawn: Scenery.Frame?
    /// In this size.
    private var size = CGSize.zero
    private var pictures: [Int: PictureLayer] = [:]
    private let scrim = CALayer()

    override init() {
        super.init()
        masksToBounds = true
        addSublayer(scrim)
    }

    /// Core Animation copies a layer to move it.
    override init(layer: Any) { super.init(layer: layer) }

    required init?(coder: NSCoder) { nil }

    /// Sets what is another than at the last frame, all of it at once.
    func draw(_ frame: Scenery.Frame) {
        guard frame != drawn || size != bounds.size else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        let there = size == bounds.size ? frame.pictures.map(\.id) : []
        (drawn, size) = (frame, bounds.size)
        for gone in Set(pictures.keys).subtracting(there) {
            pictures.removeValue(forKey: gone)?.removeFromSuperlayer()
        }
        for picture in frame.pictures {
            let layer = pictures[picture.id] ?? PictureLayer(size: bounds.size)
            if layer.superlayer == nil {
                pictures[picture.id] = layer
                insertSublayer(layer, below: scrim)
            }
            layer.draw(picture, in: frame.light)
        }
        scrim.frame = bounds
        scrim.backgroundColor = Paint.ground.colour(in: frame.light, alpha: frame.scrim)
    }
}

/// The picture of one track, or without one the rings alone.
private final class PictureLayer: CALayer {
    private var drawn: Scenery.Picture?
    private var light: Scenery.Light?
    private var backdrop = Backdrop(track: nil, hue: 0, shorterSide: 0)
    private var fields: [CAGradientLayer] = []
    private var rings: [CALayer] = []

    init(size: CGSize) {
        super.init()
        frame = CGRect(origin: .zero, size: size)
        masksToBounds = true
    }

    override init(layer: Any) { super.init(layer: layer) }

    required init?(coder: NSCoder) { nil }

    func draw(_ picture: Scenery.Picture, in light: Scenery.Light) {
        let isNew = picture.track != drawn?.track || picture.hue != drawn?.hue || drawn == nil
        if isNew {
            backdrop = Backdrop(
                track: picture.track, hue: picture.hue,
                shorterSide: min(bounds.width, bounds.height))
            build()
        }
        if isNew || light != self.light { colour(in: light) }
        for (layer, field) in zip(fields, backdrop.fields) {
            layer.position = field.centre(in: bounds.size, after: picture.seconds)
        }
        opacity = Float(picture.opacity)
        (drawn, self.light) = (picture, light)
    }

    private func build() {
        for layer in fields + rings { layer.removeFromSuperlayer() }
        fields = backdrop.fields.map { field in
            let layer = CAGradientLayer()
            layer.type = .radial
            // From the middle to the edges, `closest-side` in CSS.
            (layer.startPoint, layer.endPoint) = (CGPoint(x: 0.5, y: 0.5), CGPoint(x: 1, y: 1))
            layer.bounds.size = CGSize(width: field.width, height: field.height)
            layer.setAffineTransform(CGAffineTransform(rotationAngle: field.rotation * .pi / 180))
            return layer
        }
        let centre = CGPoint(
            x: backdrop.ringCentre.x / 100 * bounds.width,
            y: backdrop.ringCentre.y / 100 * bounds.height)
        rings = backdrop.rings.map { diameter in
            let layer = CALayer()
            layer.bounds.size = CGSize(width: diameter, height: diameter)
            layer.position = centre
            layer.cornerRadius = diameter / 2
            layer.borderWidth = 1
            return layer
        }
        for layer in fields + rings { addSublayer(layer) }
    }

    /// The light goes on each part, and not on the whole as in the web app: what comes out is the same, and no
    /// filter has to go over the window again and again.
    private func colour(in light: Scenery.Light) {
        backgroundColor = Paint.ground.colour(in: light)
        for (layer, field) in zip(fields, backdrop.fields) {
            let (red, green, blue) = field.displayP3
            let paint = Paint([red, green, blue])
            layer.colors = [field.alpha, 0].map { paint.colour(in: light, alpha: $0) }
        }
        for ring in rings { ring.borderColor = Paint.ring.colour(in: light, alpha: 0.06) }
    }
}

/// A colour in Display P3.
private struct Paint {
    static let ground = Paint(Tokens.Colour.bg0)
    static let ring = Paint(Tokens.Colour.text1)

    private static let space = CGColorSpace(name: CGColorSpace.displayP3)!
    private let parts: SIMD3<Double>

    /// What the screen cannot show is cut off, as a browser does.
    init(_ parts: SIMD3<Double>) { self.parts = parts.clamped(lowerBound: .zero, upperBound: .one) }

    private init(_ colour: Color) {
        let parts = colour.resolve(in: EnvironmentValues()).cgColor
            .converted(to: Self.space, intent: .relativeColorimetric, options: nil)!.components!
        self.init(SIMD3(parts[0], parts[1], parts[2]))
    }

    func colour(in light: Scenery.Light, alpha: Double = 1) -> CGColor {
        let lit = light.on(parts)
        return CGColor(colorSpace: Self.space, components: [lit.x, lit.y, lit.z, alpha])!
    }
}
