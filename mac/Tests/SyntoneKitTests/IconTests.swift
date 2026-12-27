import AppKit
import Testing

/// The icon of the app in each of its sizes, which the build takes from `mac/bundle/Assets.xcassets`. They
/// are made of the two drawings in `docs/design/icon/`, by `make mac-icon`, and are in git, so that nobody
/// needs Chrome to build the app.
@Suite struct IconTests {
    private static let made = MusicFolder.repository
        .appending(path: "mac/bundle/Assets.xcassets/AppIcon.appiconset")
    private static let isWriting = ProcessInfo.processInfo.environment["MAC_ICON"] == "write"

    /// The small one has its bars on whole pixels.
    private static let drawings = [
        16: "icon-small", 32: "icon-small", 64: "icon", 128: "icon", 256: "icon", 512: "icon",
        1024: "icon",
    ]

    @Test func eachSizeIsAsItsDrawing() async throws {
        for (size, drawn) in try await Self.draw() {
            let file = Self.made.appending(path: "\(size).png")
            if Self.isWriting {
                let png = NSBitmapImageRep(cgImage: drawn).representation(
                    using: .png, properties: [:])
                try #require(png).write(to: file)
            }
            let made = try #require(NSBitmapImageRep(data: Data(contentsOf: file))?.cgImage)
            #expect(made.width == size && made.height == size)
            // Another version of Chrome may round in its own way.
            let difference = zip(try Self.colours(drawn), try Self.colours(made)).lazy
                .map { abs(Int($0) - Int($1)) }.max()
            #expect(
                try #require(difference) <= 1,
                "\(size).png is not as \(Self.drawings[size]!).svg: `make mac-icon`")
        }
    }

    /// macOS asks for an icon by its size in points, and by the pixels of the screen for a point.
    @Test func eachSizeThatMacOSAsksForIsThere() throws {
        struct Contents: Decodable {
            struct Image: Decodable { let filename, size, scale, idiom: String }
            let images: [Image]
        }
        let contents = try JSONDecoder().decode(
            Contents.self, from: Data(contentsOf: Self.made.appending(path: "Contents.json")))
        #expect(
            contents.images.map { "\($0.idiom) \($0.size)@\($0.scale) \($0.filename)" } == [
                "mac 16x16@1x 16.png", "mac 16x16@2x 32.png", "mac 32x32@1x 32.png",
                "mac 32x32@2x 64.png", "mac 128x128@1x 128.png", "mac 128x128@2x 256.png",
                "mac 256x256@1x 256.png", "mac 256x256@2x 512.png", "mac 512x512@1x 512.png",
                "mac 512x512@2x 1024.png",
            ])
    }

    /// Chrome draws all of them on one page, each beside the smaller one before it.
    private static func draw() async throws -> [Int: CGImage] {
        let folder = MusicFolder.repository.appending(path: "docs/design/icon")
        let images = drawings.map { size, drawing in
            """
            <img src="\(folder.absoluteString)/\(drawing).svg" width="\(size)"
                style="position: absolute; top: 0; left: \(size)px">
            """
        }
        let page = FileManager.default.temporaryDirectory.appending(path: "syntone-\(UUID()).html")
        defer { try? FileManager.default.removeItem(at: page) }
        try images.joined().write(to: page, atomically: true, encoding: .utf8)
        let picture = try #require(
            await Chrome.picture(of: page, size: CGSize(width: 2048, height: 1024), scale: 1)
                .cgImage)
        return try Dictionary(
            uniqueKeysWithValues: drawings.keys.map {
                let place = CGRect(x: $0, y: 0, width: $0, height: $0)
                return ($0, try #require(picture.cropping(to: place)))
            })
    }

    /// Red, green, blue and one more of each pixel, one after the other.
    private static func colours(_ picture: CGImage) throws -> [UInt8] {
        let context = try #require(
            CGContext(
                data: nil, width: picture.width, height: picture.height, bitsPerComponent: 8,
                bytesPerRow: picture.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.draw(
            picture, in: CGRect(x: 0, y: 0, width: picture.width, height: picture.height))
        return Array(
            UnsafeRawBufferPointer(start: context.data, count: picture.width * picture.height * 4))
    }
}
