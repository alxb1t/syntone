import AppKit
import Testing

/// Draws a page as Chrome does, which is not seen.
enum Chrome {
    /// Its upper left part, `size` in points.
    static func picture(of page: URL, size: CGSize, scale: Int) async throws -> NSBitmapImageRep {
        let folder = FileManager.default.temporaryDirectory.appending(path: "syntone-\(UUID())")
        defer { try? FileManager.default.removeItem(at: folder) }
        let picture = folder.appending(path: "picture.png")
        let chrome = Process()
        chrome.executableURL = URL(
            filePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        chrome.arguments = [
            "--headless=new", "--no-first-run", "--hide-scrollbars",
            "--user-data-dir=\(folder.path)", "--force-device-scale-factor=\(scale)",
            "--window-size=\(Int(size.width)),\(Int(size.height))", "--virtual-time-budget=3000",
            // Whatever is set on this Mac, and whatever screen it has.
            "--force-prefers-no-reduced-motion", "--force-color-profile=srgb",
            "--screenshot=\(picture.path)", page.absoluteString,
        ]
        chrome.standardError = FileHandle.nullDevice
        // It holds no thread meanwhile, for the other tests need them.
        try await withCheckedThrowingContinuation { (ended: CheckedContinuation<Void, any Error>) in
            chrome.terminationHandler = { _ in ended.resume() }
            do { try chrome.run() } catch {
                chrome.terminationHandler = nil
                ended.resume(throwing: error)
            }
        }
        return try #require(NSBitmapImageRep(data: Data(contentsOf: picture)))
    }
}
