import Foundation
import Testing

@testable import SyntoneKit

/// What the server writes while the app is open, with the cases of the web app:
/// `web/src/player/read-again.test.ts` and `web/browser/new-tracks.spec.ts`.
///
/// Each time that `look` lets pass is 3 seconds: what was written shows after it, so in fewer than 5.
@MainActor @Suite final class OtherAppTests: PlayerSuite {
    // MARK: The tracks

    @Test func whatIsWrittenOfATrackShowsAndTheSoundGoesOn() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)

        try folder.run(
            """
            UPDATE verdicts SET liked = 1, own_name = 'Rain' WHERE track = '\(left.id)';
            UPDATE tracks SET category = 'Cinematic', mood = 'Steady' WHERE id = '\(left.id)'
            """)
        try await look(player)

        let track = try #require(player.track)
        #expect(player.library.tracks.first == track)
        #expect(track.name == "Rain")
        #expect(track.isLiked)
        #expect(track.category == "Cinematic" && track.mood == "Steady")
        #expect(player.library.count(of: .favourites) == 1)
        #expect(player.isReady)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        #expect(!player.hasPrevious)
        #expect(files.asked == ["left", "right"])  // neither was opened again
    }

    /// By a *keep* in the audition, which leaves all else of it as it is.
    @Test func aTrackThatIsJudgedInTheOtherAppIsNewNoMore() async throws {
        let player = try await open([left, right])
        #expect(player.library.tracks.map(\.isNew) == [true, true])

        try folder.run("UPDATE verdicts SET heard = 1 WHERE track = '\(right.id)'")
        try await look(player)

        #expect(player.library.tracks.map(\.isNew) == [true, false])
    }

    @Test func theSelectionOfTheOtherAppDoesNotFollow() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])

        try folder.run("UPDATE player SET mood = 'Steady'")
        try await look(player)

        #expect(player.selection == .everything)
        #expect(player.track?.name == "left")
    }

    @Test func thePulseThatTheOtherAppSetsForAMoodIsHeard() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])
        player.play()
        try await ready(player)
        #expect(try record(second).left.dropFirst(soft).allSatisfy { $0 == 0.5 })

        try folder.run("UPDATE moods SET pulse = 'High' WHERE name = 'Calm'")
        try await look(player)

        #expect(player.pulse == .high)
        #expect(abs(try record(second).left.min()! - 0.125) < 0.001)
        player.next()
        #expect(player.pulse == .off)
        try await ready(player)
        _ = try record(second)
        #expect(try record(second).right.allSatisfy { $0 == 0.5 })
    }

    @Test func aTrackWhoseMoodIsPutRightPulsesAsThatOne() async throws {
        let player = try await open([left, right])
        try folder.run("UPDATE moods SET pulse = 'High' WHERE name = 'Driving'")
        player.play()
        try await ready(player)
        _ = try record(second)

        try folder.run("UPDATE tracks SET mood = 'Driving' WHERE id = '\(left.id)'")
        try await look(player)

        #expect(player.pulse == .high)
        #expect(abs(try record(second).left.min()! - 0.125) < 0.001)
    }

    @Test func whatIsSetHereGoesBeforeWhatTheOtherAppSetMeanwhile() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE moods SET pulse = 'Medium'")
        player.setPulse(.high)
        try server.commit()
        try await look(player)
        #expect(player.pulse == .high)

        try await saved(player)
        #expect(player.library.pulses["Calm"] == .high)
        #expect(player.library.pulses["Steady"] == .medium)
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "High")
    }

    /// Kept here, it went before what was read, and the next save wrote it over the newer one.
    @Test func aStrengthThatCouldNotBeSavedIsNotWrittenLaterOverTheOneOfTheOtherApp() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])
        try folder.run(
            "CREATE TRIGGER refuse BEFORE UPDATE ON moods BEGIN SELECT raise(ABORT, 'no'); END")
        player.setPulse(.high)
        try await saved(player)
        #expect(player.notSaved == .unwritable("no"))

        try folder.run("DROP TRIGGER refuse; UPDATE moods SET pulse = 'Low' WHERE name = 'Calm'")
        try await look(player)
        #expect(player.pulse == .low)

        player.next()
        #expect(player.track?.mood == "Steady")
        player.setPulse(.medium)
        try await saved(player)

        #expect(player.notSaved == nil)
        #expect(player.library.pulses["Calm"] == .low)
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "Low")
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Steady'") == "Medium")
    }

    /// The library takes every strength of a mood but High.
    private static let refuseHigh = """
        CREATE TRIGGER refuse BEFORE UPDATE ON moods WHEN new.pulse = 'High'
        BEGIN SELECT raise(ABORT, 'no'); END
        """

    /// Of two quick presses the first is refused, and the second is on screen all the time.
    @Test func aStrengthThatWasSetAgainBeforeTheFirstWasRefusedStaysAndIsSaved() async throws {
        let player = try await open([left, right])
        try folder.run(Self.refuseHigh)
        var shown: [PulseStrength] = []
        let tell = player.pulses.onNotSaved
        player.pulses.onNotSaved = { [unowned player] in
            tell($0)
            shown.append(player.pulse)
        }
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")

        player.setPulse(.high)
        await settle()
        player.setPulse(.low)
        try server.commit()
        try await saved(player)

        #expect(shown == [.low])
        #expect(player.pulse == .low)
        #expect(player.notSaved == nil)
        #expect(try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'") == "Low")
    }

    /// The strength of another mood, set meanwhile, is saved without the one that was refused.
    @Test func aStrengthThatWasRefusedIsNotSentAgainWithTheOneOfAnotherMood() async throws {
        let player = try await open([left, Self.tone("right", 0, 0.5, mood: "Steady")])
        try folder.run(Self.refuseHigh)
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")

        player.setPulse(.high)
        await settle()
        player.next()
        player.setPulse(.low)
        try server.commit()
        try await saved(player)

        #expect(player.library.pulses == ["Calm": .off, "Steady": .low, "Driving": .off])
        let inOrder = "SELECT group_concat(pulse) FROM (SELECT pulse FROM moods ORDER BY position)"
        #expect(try folder.value(inOrder) == "Off,Low,Off")
        // The other was set before this was told, so that it was saved leaves it told.
        #expect(player.notSaved == .unwritable("no"))
    }

    /// The same strength is pressed again while its save waits, and that save is refused: the second is
    /// not sent after it, as in the web app. What is shown and heard is what the library has, and it is
    /// told. The library would take the second one.
    @Test(arguments: [[PulseStrength.high, .high], [.high, .low, .high]])
    func aStrengthThatWasSetAgainToTheOneThatIsRefusedIsAsTheLibraryHasIt(
        presses: [PulseStrength]
    ) async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        try folder.run(
            "CREATE TRIGGER refuse BEFORE UPDATE ON moods BEGIN SELECT raise(ABORT, 'no'); END")
        let tell = player.pulses.onNotSaved
        player.pulses.onNotSaved = { [folder] in
            try? folder.run("DROP TRIGGER IF EXISTS refuse")
            tell($0)
        }
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")

        player.setPulse(presses[0])
        await settle()
        for press in presses.dropFirst() { player.setPulse(press) }
        try server.commit()
        try await saved(player)

        let kept = try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'")
        let inLibrary = try #require(PulseStrength(rawValue: kept ?? ""))
        #expect(player.pulse == inLibrary)
        _ = try record(second)
        let quietest = Double(try record(second).left.min()!)
        #expect(abs(quietest - 0.5 * (1 - inLibrary.depth)) < 0.001)
        #expect(inLibrary == .off)
        #expect(player.notSaved == .unwritable("no"))
    }

    @Test func newTracksPlayInThisRoundAndDisturbNeitherTheSoundNorTheNextTrack() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right])
        player.play()
        try await ready(player)
        var heard = try record(second)

        try folder.add(both)
        try await look(player)
        #expect(names(player).contains("both"))
        #expect(player.track?.name == "left")
        heard = heard + (try record(5 * second))
        try await until { player.track?.name == "right" }
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
        try await ready(player)
        #expect(files.asked == ["left", "right", "both"])
        player.next()
        #expect(player.track?.name == "both")
    }

    @Test func aTrackThatComesWhileTheOnlyOnePlaysIsTheNextOne() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6)])
        player.play()
        try await ready(player)
        var heard = try record(second)

        try folder.add(right)
        try await look(player)
        try await ready(player)
        heard = heard + (try record(5 * second))
        try await until { player.track?.name == "right" }

        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
    }

    /// Also one that is brought back, or is measured only now.
    @Test func aTrackThatComesForASelectionWithoutOneIsThereAndPaused() async throws {
        let player = try await open([left, right], selection: "favourites = 1")
        #expect(player.track == nil)
        try folder.run("UPDATE verdicts SET liked = 1 WHERE track = '\(right.id)'")
        try await look(player)
        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
    }

    @Test func oneThatIsNotForMeOrIsBroughtBackInTheOtherAppGoesAndComes() async throws {
        let player = try await open([left, right])
        func mark(_ time: String) throws {
            try folder.run(
                "UPDATE verdicts SET not_for_me_at = \(time) WHERE track = '\(right.id)'")
        }
        try mark("'2026-12-26T12:00:00Z'")
        try await look(player)
        #expect(names(player) == ["left"])
        player.next()
        #expect(player.track?.name == "left")

        try mark("NULL")
        try await look(player)
        #expect(names(player) == ["left", "right"])
        player.next()
        #expect(player.track?.name == "right")
    }

    /// As on the web: the one that plays does so to its end or to the next press, and can be gone back
    /// to as long as there is a file.
    @Test(arguments: [true, false])
    func theCurrentTrackPlaysOnWhenTheOtherAppTakesItOut(isDeleted: Bool) async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        var heard = try record(second)
        if isDeleted {
            try folder.delete(left)
        } else {
            try folder.run(
                """
                UPDATE verdicts SET not_for_me_at = '2026-12-26T12:00:00Z'
                WHERE track = '\(left.id)'
                """)
        }
        try await look(player)

        #expect(names(player) == ["right"])
        #expect(player.track?.name == "left")
        #expect(player.isPlaying)
        // Longer than what of it is in the memory.
        let on = try record(20 * second)
        #expect(on.left.allSatisfy { $0 == 0.5 })
        heard = heard + on

        player.next()
        #expect(player.track?.name == "right")
        try await ready(player)
        heard = heard + (try record(2 * second))
        #expect(isLevel(heard, 0, 0.5))
        #expect(heard.largestStep < click)
        #expect(!player.isBroken)

        player.previous()
        if isDeleted {
            try await until { player.track?.name == "right" }  // it is passed over
        } else {
            #expect(player.track?.name == "left")
        }
        try await ready(player)
        #expect(player.isPlaying)
    }

    @Test func aTrackThatWaitsForItsTurnGivesWayWhenItIsDeleted() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right, both])
        player.play()
        try await ready(player)
        var heard = try record(second)

        try folder.delete(right)
        try await look(player)
        try await ready(player)
        heard = heard + (try record(5 * second))
        try await until { player.track?.name == "both" }

        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.largestStep < click)
    }

    /// The sound goes over into it after the player has seen that it did not, and before it can take it
    /// back.
    @Test(arguments: [false, true])
    func aTrackThatWaitsAndBeginsAtTheVeryMomentInWhichItGoesGivesWayToAnother(
        isDeleted: Bool
    ) async throws {
        let left = Self.tone("left", 0.5, 0, seconds: 8)
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        var heard = try record(4 * second - 100)
        onChoice = { [unowned self] in
            onChoice = {}
            heard = heard + (try! record(200))
        }

        if isDeleted {
            try folder.delete(right)
            try await look(player)
        } else {
            player.notForMe(right.id)
        }
        try await ready(player)
        heard = heard + (try record(3 * second))

        #expect(player.track?.name == "both")
        #expect(files.asked == ["left", "right", "both", "left"])
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.largestStep < click)
        player.previous()
        #expect(player.track?.name == "left")
    }

    @Test func aTrackThatIsNotForMeAndStillPlaysHereCanBeSaidSoHereToo() async throws {
        let player = try await open([left, right])
        try folder.run(
            """
            UPDATE verdicts SET not_for_me_at = '2026-12-26T12:00:00Z' WHERE track = '\(left.id)'
            """)
        try await look(player)
        #expect(player.track?.name == "left")
        player.setLiked(true, of: left.id)
        #expect(player.track?.isLiked == true)

        player.notForMe(left.id)
        try await saved(player)

        #expect(player.track?.name == "right")
        #expect(names(player) == ["right"])
        #expect(player.tracksNotSaved.isEmpty)
    }

    // MARK: Both apps at once

    /// Whichever of the two comes first.
    @Test func whatWasJustSetHereIsNeverOverwrittenByARead() async throws {
        let player = try await open([left, right])
        for round in 1...40 {
            let isLiked = !round.isMultiple(of: 2)
            try folder.run("UPDATE verdicts SET liked = \(isLiked) WHERE track = '\(right.id)'")
            let looks = player.looks
            try await until { time.isAwaited(within: .seconds(3)) }
            time.pass(.seconds(3))
            for _ in 0..<(round % 8) { await Task.yield() }
            player.setLiked(isLiked, of: left.id)
            while player.looks == looks || player.isSaving {
                #expect(player.track?.isLiked == isLiked)
                await Task.yield()
            }
            #expect(player.library.tracks.map(\.isLiked) == [isLiked, isLiked])
        }
    }

    @Test func whatIsNotForMeHereIsNotBroughtBackByARead() async throws {
        let tracks = (0..<12).map { Self.tone("t\($0)", 0.02, 0, seconds: 1) }
        let player = try await open(tracks)
        for (i, track) in tracks.dropLast().enumerated() {
            try folder.run("UPDATE tracks SET mood = '\(i.isMultiple(of: 2) ? "Calm" : "Steady")'")
            let looks = player.looks
            try await until { time.isAwaited(within: .seconds(3)) }
            time.pass(.seconds(3))
            for _ in 0..<(i % 6) { await Task.yield() }
            player.notForMe(track.id)
            while player.looks == looks || player.isSaving {
                #expect(!names(player).contains(track.name))
                await Task.yield()
            }
            #expect(names(player) == tracks[(i + 1)...].map(\.name))
        }
    }

    /// The save waits for the server, and what that has written then is read after it.
    @Test func whatTheOtherAppWritesWhileASaveIsOnItsWayIsNotMissed() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting(
            "UPDATE verdicts SET liked = 1, own_name = 'Rain' WHERE track = '\(right.id)'")
        player.setLiked(true, of: left.id)
        await settle()
        try server.commit()
        try await saved(player)

        try await look(player)

        #expect(names(player) == ["left", "Rain"])
        #expect(player.library.tracks.allSatisfy { $0.isLiked })
    }

    /// What it goes back to is what the library has now, not what it had before the press.
    @Test func aLikeThatIsNotSavedGoesBackToThatOfTheOtherApp() async throws {
        let player = try await open([left, right])
        let refuse = """
            CREATE TRIGGER refuse BEFORE UPDATE ON verdicts BEGIN SELECT raise(ABORT, 'no'); END
            """
        try folder.run("UPDATE verdicts SET liked = 1 WHERE track = '\(left.id)'; \(refuse)")
        player.setLiked(true, of: left.id)
        try await saved(player)
        #expect(player.tracksNotSaved.map(\.why) == [.unwritable("no")])

        try await look(player)

        #expect(player.track?.isLiked == true)
    }

    // MARK: The file

    @Test func aLibraryThatIsMadeWhileTheAppIsOpenTurnsUpWithItsSettings() async throws {
        let player = await start()
        #expect(player.isLoaded)
        #expect(player.track == nil)
        #expect(player.refusal == .noLibrary(in: folder.url.path))
        player.choose(.favourites)
        #expect(player.selection == .everything)  // there is nothing to choose from yet

        try folder.addLibrary(of: [])
        try folder.run("UPDATE player SET mood = 'Steady'; UPDATE moods SET pulse = 'High'")
        try await look(player)
        #expect(player.refusal == nil)
        #expect(player.library.moods.count == 3)
        #expect(player.track == nil)
        #expect(player.selection == .tracks(mood: "Steady"))

        try folder.add(Self.tone("right", 0, 0.5, mood: "Steady"))
        try await look(player)
        #expect(player.track?.name == "right")
        #expect(player.pulse == .high)
        player.play()
        try await ready(player)
    }

    @Test func aLibraryThatGoesAwayIsToldAndTheTrackPlaysToItsEndAndNoneAfterIt() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right])
        player.play()
        try await ready(player)
        _ = try record(second)

        try folder.removeLibrary()
        try await look(player)
        #expect(names(player) == [])
        #expect(player.refusal == .noLibrary(in: folder.url.path))
        #expect(player.track?.name == "left")
        #expect(player.isPlaying)
        player.setLiked(true, of: left.id)
        try await saved(player)
        #expect(player.tracksNotSaved.map(\.why) == [.noLibrary(in: folder.url.path)])
        #expect(try folder.names().allSatisfy { !$0.hasPrefix("syntone.db") })

        _ = try record(5 * second)
        try await until { player.track == nil }
        #expect(!player.isPlaying && !player.isBroken)
        try await look(player)
        #expect(player.refusal == .noLibrary(in: folder.url.path))

        try folder.addLibrary(of: [right])
        try await look(player)
        #expect(player.refusal == nil)
        #expect(player.track?.name == "right")
    }

    /// The same file with the same version as before. That it was gone is seen by a look, or, before the next
    /// one, by a track that is to play.
    @Test(arguments: [true, false])
    func aFolderThatWasAwayForAMomentHasItsTracksAgain(isSeenByALook: Bool) async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)

        try folder.goAway()
        if isSeenByALook {
            try await look(player)
        } else {
            player.play(both.id)
            try await until { player.track == nil }
        }
        #expect(names(player) == [])
        #expect(player.refusal == .noLibrary(in: folder.url.path))

        try folder.comeBack()
        for _ in 0..<2 { try await look(player) }
        #expect(names(player) == ["left", "right", "both"])
        #expect(player.refusal == nil)
        #expect(player.cannotPlay.isEmpty)
        player.play()
        try await ready(player)
        #expect(player.isPlaying)
    }

    /// All that can be pressed.
    private func pressAll(_ player: Player) {
        player.setLiked(true, of: left.id)
        player.setLiked(false, of: right.id)
        player.choose(.favourites)
        player.setPulse(.high)
        player.notForMe(both.id)
    }

    @Test(arguments: [2, 5])
    func whenTheVersionChangesItSaysSoWritesNothingAndPlaysOnUntilItIsRightAgain(
        version: Int
    ) async throws {
        var right = right
        right.isLiked = true
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)
        try folder.run(
            "UPDATE meta SET schema_version = \(version); PRAGMA wal_checkpoint(TRUNCATE)")
        let before = try Data(contentsOf: folder.database)
        let other = try folder.watch()

        try await look(player)
        #expect(player.refusal == .otherVersion(version))
        #expect(player.track?.name == "left")
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        pressAll(player)
        try await saved(player)
        try await look(player)

        #expect(try !other.sawAWrite())
        #expect(try Data(contentsOf: folder.database) == before)
        #expect(player.refusal == .otherVersion(version))
        #expect(player.notSaved == .otherVersion(version))
        #expect(Set(player.tracksNotSaved.map(\.name)) == ["left", "right", "both"])
        #expect(player.library.tracks.map(\.isLiked) == [false, true, false])
        #expect(player.isPlaying)

        try folder.run("UPDATE meta SET schema_version = 4")
        try await look(player)
        #expect(player.refusal == nil)
        player.setLiked(true, of: left.id)
        try await saved(player)
        #expect(player.tracksNotSaved.map(\.name).sorted() == ["both", "right"])
        #expect(try other.sawAWrite())
    }

    @Test func aLibraryThatIsOfAnotherVersionAtTheStartIsThereOnceItIsRight() async throws {
        try folder.addLibrary(of: [left, right])
        try folder.run(
            """
            UPDATE moods SET pulse = 'High'; UPDATE meta SET schema_version = 2;
            PRAGMA wal_checkpoint(TRUNCATE)
            """)
        let before = try Data(contentsOf: folder.database)
        let other = try folder.watch()
        let player = await start()
        #expect(player.refusal == .otherVersion(2))

        player.choose(.favourites)
        player.setLiked(true, of: left.id)
        player.notForMe(left.id)
        player.setPulse(.low)
        try await saved(player)
        #expect(try !other.sawAWrite())
        #expect(try Data(contentsOf: folder.database) == before)

        try folder.run("UPDATE meta SET schema_version = 4")
        try await look(player)
        #expect(player.refusal == nil)
        #expect(player.track?.name == "left")
        #expect(player.pulse == .high)  // without a track nothing was set
    }

    @Test func loadedOnceMoreItStaysAsItIs() async throws {
        let player = try await open([left, right])
        player.next()
        try folder.run("UPDATE player SET favourites = 1")

        await player.load()  // the window was closed and opened again

        #expect(player.selection == .everything)
        #expect(player.track?.name == "right")
    }
}
