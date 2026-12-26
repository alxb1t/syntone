import Foundation
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// What went wrong is told in the window, though no frame of the design has it.
@MainActor @Suite final class NoticeTests: WindowSuite {
    private let newer = LibraryRefusal.otherVersion(4).message

    @Test func whileAllIsWellNothingIsTold() async throws {
        #expect(Told(by: try await open([left])) == nil)
    }

    @Test func aLikeThatWasNotSavedIsToldUntilItIsSeen() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try folder.run("UPDATE meta SET schema_version = 4")
        try await window.click("Like")
        try await until { window.has("left was not saved. \(newer)") }
        #expect(try window.part("Like").value == "0")
        // The notice stands between the selection and the clock.
        let place = try window.place(of: "left was not saved. \(newer)")
        #expect(place.minY > 88 && place.maxY < 230)

        try await window.click("OK")
        #expect(player.tracksNotSaved.isEmpty)
        try await until { !window.has("OK") }
    }

    @Test func aChoiceThatWasNotSavedIsToldUntilOneIs() async throws {
        let player = try await open([left, right])
        let window = await openWindow(for: player)
        try folder.run("UPDATE meta SET schema_version = 4")
        await window.press(TestWindow.Key.steps[2])
        try await until { window.has("The last choice was not saved. \(newer)") }
        #expect(!window.has("OK"))  // it goes by itself
        #expect(player.pulse == .medium)

        try folder.run("UPDATE meta SET schema_version = 3")
        await window.press(TestWindow.Key.steps[3])
        try await until { !window.parts.contains { $0.value.contains("not saved") } }
    }

    @Test func manyThingsAreToldInOneTextAndTheReasonOnce() async throws {
        let player = try await open([left, right, both])
        try folder.run("UPDATE meta SET schema_version = 4")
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
        #expect(told.tracks.count == 3)

        player.forgetNotSaved(of: told.tracks[0])
        let next = try #require(player.tracksNotSaved.first?.name)
        #expect(
            try #require(Told(by: player)).text.hasSuffix(
                "\(next) and another track were not saved."))
    }

    @Test func aLibraryOfAnotherVersionIsRefusedAndIsThereOnceItCanBeRead() async throws {
        try folder.addLibrary(of: [left])
        try folder.run("UPDATE meta SET schema_version = 4")
        let player = await start()
        let window = await openWindow(for: player)
        #expect(window.has(newer))
        #expect(!window.has("Play"))

        try folder.run("UPDATE meta SET schema_version = 3")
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
        try folder.run("UPDATE meta SET schema_version = 4")
        try await look(player)
        try await until { window.has(newer) }
        #expect(window.has("left") && window.has("Pause"))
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

    // MARK: Nothing to play. Its looks are of the frames 04 and 05

    @Test func whenNothingMatchesOnePressPlaysTheNearest() async throws {
        let player = try await open([left], selection: "category = 'Electronic', mood = 'Driving'")
        let window = await openWindow(for: player)
        #expect(window.has("Electronic · Driving, 0 tracks"))
        #expect(window.has("Nothing in Electronic · Driving"))
        #expect(window.has("Electronic, 1 track"))
        #expect(try !window.part("Play").isEnabled)
        #expect(!window.has("Like"))
        try await window.click("Electronic · Calm, 1 track")
        #expect(player.isPlaying)
        try await until { window.has("left") }
    }

    @Test func anEmptyLibrarySaysWhereTracksAreMade() async throws {
        let window = await openWindow(for: try await open([]))
        #expect(window.has("No tracks yet"))
        #expect(window.has("Tracks are made in the web app."))
        #expect(window.has("Session clock 0:00:00, this sitting"))
        for name in ["Everything, 0 tracks", "Previous", "Play", "Next"] {
            #expect(try !window.part(name).isEnabled, "\(name)")
        }
    }
}
