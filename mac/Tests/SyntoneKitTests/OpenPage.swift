import Foundation

/// The Library of the web app in Chrome, which is not seen. It says each time that the like of one track
/// has changed there, and is never touched. It is gone after the test, also when the test is killed.
final class OpenPage {
    private let process = Process()
    /// It tells the page the link. The page is open until this is closed, by us or by our end.
    private let leash = Pipe()
    private let said: Said

    /// Playwright is the one of the web app's own tests in the browser. What it says of a link that did not
    /// open has the link in it, and with it the key.
    private static let script = """
        import { chromium } from '@playwright/test';
        const [address, name] = process.argv.slice(1);
        process.stdin.on('end', () => process.exit());
        const link = await new Promise((tell) => process.stdin.once('data', (it) => tell(String(it))));
        process.stdin.resume();
        const browser = await chromium.launch({ channel: 'chrome' });
        const page = await browser.newPage();
        await page.goto(link).catch((error) => {
          throw new Error(error.message.replaceAll(link, 'the link'));
        });
        await page.goto(address + '/library');
        const heart = page.getByRole('button', { name: 'Like ' + name, exact: true });
        for (let last; ; ) {
          const now = await heart.getAttribute('aria-pressed', { timeout: 60_000 });
          if (now !== last) console.log('liked: ' + now);
          last = now;
          await page.waitForTimeout(50);
        }
        """

    init(of server: Server, showing name: String) throws {
        process.executableURL = URL(filePath: "/usr/bin/env")
        process.arguments = [
            "node", "--input-type=module", "--eval", Self.script, server.address.absoluteString,
            name,
        ]
        process.currentDirectoryURL = MusicFolder.repository.appending(path: "web")
        process.standardInput = leash
        try leash.fileHandleForWriting.write(contentsOf: Data(server.link.absoluteString.utf8))
        said = Said(by: process)
        try process.run()
    }

    deinit {
        try? leash.fileHandleForWriting.close()
        process.waitForItsEnd()
    }

    /// The likes it has shown, one after the other. When it could not go on it throws what it said.
    func likes() throws -> [Bool] {
        let (text, isOver) = said.now
        if isOver { throw Server.NotThere(description: "the page has ended:\n\(text)") }
        return text.split(separator: "\n").compactMap {
            ["liked: true": true, "liked: false": false][$0]
        }
    }
}
