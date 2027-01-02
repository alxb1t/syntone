import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// What went wrong is told in the window, though no frame of the design has it.
@MainActor @Suite final class NoticeTests: WindowSuite {
    private let newer = LibraryRefusal.otherVersion(5).message

    @Test func whileAllIsWellNothingIsTold() async throws {
        #expect(Told(by: try await open([left])) == nil)
    }

    @Test func aLikeThatWasNotSavedIsToldUntilItIsSeen() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try folder.run("UPDATE meta SET schema_version = 5")
        try await window.click("Like")
        try await until { window.has("left was not saved. \(newer)") }
        #expect(try window.part("Like").value == "0")
        // The notice stands between the selection and the clock.
        let place = try window.place(of: "left was not saved. \(newer)")
        #expect(place.minY > 68 && place.maxY < 190)

        try await window.click("OK")
        #expect(player.tracksNotSaved.isEmpty)
        try await until { !window.has("OK") }
    }

    @Test func aChoiceThatWasNotSavedIsToldUntilOneIs() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try folder.run("UPDATE meta SET schema_version = 5")
        await window.press(TestWindow.Key.steps[2])
        try await until { window.has("The last choice was not saved. \(newer)") }
        #expect(window.has("OK"))
        #expect(player.pulse == .off)  // again as the library has it

        try folder.run("UPDATE meta SET schema_version = 4")
        await window.press(TestWindow.Key.steps[3])
        try await until { !window.parts.contains { $0.value.contains("not saved") } }
        #expect(!window.has("OK"))
    }

    @Test func okTakesAwayAllThatIsToldUntilItIsSeen() async throws {
        let player = try await open([left, right, both])
        try FileManager.default.removeItem(at: folder.audio(of: right))
        player.play()
        try await ready(player)
        try folder.run("UPDATE meta SET schema_version = 5")
        player.setPulse(.high)
        player.setLiked(true, of: left.id)
        try await saved(player)
        let window = await openWindow(for: player)
        #expect(
            window.has(
                "right cannot be played. The last choice was not saved. \(newer) left was not saved."
            ))
        try await window.click("OK")
        try await until { !window.has("OK") }
        #expect(Told(by: player) == nil)
    }

    @Test func manyThingsAreToldInOneTextAndTheReasonOnce() async throws {
        let player = try await open([left, right, both])
        try folder.run("UPDATE meta SET schema_version = 5")
        player.setPulse(.high)
        for track in [left, right, both] { player.setLiked(true, of: track.id) }
        try await saved(player)
        try await look(player)
        let told = try #require(Told(by: player))
        let first = try #require(player.tracksNotSaved.first?.name)
        #expect(
            told.text
                == "\(newer) The last choice was not saved. \(first) and 2 other tracks were not saved."
        )
        #expect(told.isForOK)

        player.noticeSeen()
        for track in [right, both] {
            player.setLiked(true, of: track.id)
            try await saved(player)
        }
        #expect(
            Told(by: player)?.text == "\(newer) right and another track were not saved.")
    }

    /// It goes by itself, once the beats are a list.
    @Test func aTrackThatIsLeftOutForItsBeatsIsToldWhileTheOthersPlay() async throws {
        var bad = right
        bad.beats = "no list"
        let player = try await open([left, bad, both])
        let window = await openWindow(for: player)
        #expect(Told(by: player) == nil)

        player.play()
        try await ready(player)

        let told = "right cannot be played: its beats in the library are no list of numbers."
        try await until { window.has(told) }
        #expect(!window.has("OK"))
        #expect(player.isPlaying && player.track?.name == "left")
    }

    @Test func aLibraryOfAnotherVersionIsRefusedAndIsThereOnceItCanBeRead() async throws {
        try folder.addLibrary(of: [left])
        try folder.run("UPDATE meta SET schema_version = 5")
        let player = await start()
        let window = await openWindow(for: player)
        #expect(window.has(newer))
        #expect(!window.has("Play"))

        try folder.run("UPDATE meta SET schema_version = 4")
        try await look(player)
        try await until { window.has("left") }
        #expect(!window.has(newer))
    }

    @Test func aFileThatIsNoLibraryIsTold() async throws {
        try Data("no library, but a file that is there".utf8).write(to: folder.database)
        let window = await openWindow(for: await start())
        #expect(window.has("The file syntone.db is not a Syntone library."))
    }

    @Test func aLibraryThatIsRefusedLaterIsToldAndTheMusicGoesOn() async throws {
        let player = try await open([left, right])
        player.play()
        let window = await openWindow(for: player)
        try folder.run("UPDATE meta SET schema_version = 5")
        try await look(player)
        try await until { window.has(newer) }
        #expect(window.has("left") && window.has("Pause"))
    }

    /// As a notice while the track plays to its end, and then in the place of the track.
    @Test func aLibraryThatGoesAwayWhileATrackPlaysIsTold() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right])
        player.play()
        try await ready(player)
        _ = try record(second)
        let window = await openWindow(for: player)
        try FileManager.default.removeItem(at: folder.audio(of: right))
        try folder.removeLibrary()
        try await look(player)
        let told = "There is no library in \(folder.url.path)."
        try await until { window.has(told) }
        #expect(window.has("left") && window.has("Pause") && !window.has("OK"))
        #expect(try window.place(of: told).maxY < 275)

        _ = try record(5 * second)
        try await until { !window.has("left") }
        try await until { window.has(told) }
        #expect(Told(by: player) == nil)
        #expect(try window.place(of: told).minY > 275)
    }

    @Test func tracksThatCannotBePlayedAreTold() async throws {
        let player = try await open([left, right])
        for track in [left, right] {
            try FileManager.default.removeItem(at: folder.audio(of: track))
        }
        let window = await openWindow(for: player)
        await window.press(.space)
        try await until { window.has("None of these tracks can be played.") }
        #expect(window.has("Play"))
    }
}
