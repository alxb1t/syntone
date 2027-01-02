import Foundation
import Testing

@testable import SyntoneKit

/// A like and a *not for me*, with the cases of the web app: `web/src/player/by-track.test.ts`,
/// `changes.test.ts` and `not-for-me.test.ts`, and `web/browser/not-for-me.spec.ts`.
@MainActor @Suite final class VerdictTests: PlayerSuite {
    private func isLiked(_ track: TestTrack) throws -> Bool {
        try folder.value("SELECT max(liked) FROM verdicts WHERE track = '\(track.id)'") == "1"
    }

    private func isAway(_ track: TestTrack) throws -> Bool {
        try folder.value(
            "SELECT count(not_for_me_at) FROM verdicts WHERE track = '\(track.id)'") == "1"
    }

    // MARK: Like

    @Test func aLikeShowsAtOnceAndIsSavedAndSoIsItsTakingBack() async throws {
        let player = try await open([left, right])
        #expect(player.track?.isLiked == false)

        player.setLiked(true, of: left.id)
        #expect(player.track?.isLiked == true)
        #expect(player.library.count(of: .favourites) == 1)
        try await saved(player)
        #expect(player.track?.isLiked == true)
        #expect(try isLiked(left))

        player.setLiked(false, of: left.id)
        #expect(player.track?.isLiked == false)
        #expect(player.library.count(of: .favourites) == 0)
        try await saved(player)
        #expect(player.track?.isLiked == false)
        #expect(try !isLiked(left))
        #expect(try !isLiked(right))
        #expect(player.tracksNotSaved.isEmpty)
    }

    /// As `heard` in the library: a like sets it, and taking the like back leaves it.
    @Test func aLikedTrackIsNewNoMoreAlsoWhenTheLikeIsTakenBack() async throws {
        let player = try await open([left, right])
        #expect(player.track?.isNew == true)

        player.setLiked(true, of: left.id)
        #expect(player.track?.isNew == false)
        try await saved(player)
        player.setLiked(false, of: left.id)
        #expect(player.track?.isNew == false)
        try await saved(player)
        #expect(player.track?.isNew == false)
        #expect(player.library.tracks.map(\.isNew) == [false, true])

        // And so the library has it.
        try folder.run("UPDATE player SET mood = NULL")
        try await look(player)
        #expect(player.library.tracks.map(\.isNew) == [false, true])
        #expect(await start().library.tracks.map(\.isNew) == [false, true])
    }

    @Test func aLikeThatCannotBeSavedLeavesTheTrackNew() async throws {
        let player = try await open([left, right])
        try folder.run("UPDATE meta SET schema_version = 5")
        player.setLiked(true, of: left.id)
        #expect(player.track?.isNew == false)
        try await saved(player)
        #expect(player.track?.isNew == true)
    }

    @Test(arguments: [4, 5]) func ofQuickPressesTheLastCounts(presses: Int) async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")

        for press in 1...presses {
            player.setLiked(!press.isMultiple(of: 2), of: left.id)
            await settle()
        }
        player.setLiked(true, of: right.id)  // another track waits for none
        try server.commit()
        try await saved(player)

        #expect(try isLiked(left) == !presses.isMultiple(of: 2))
        #expect(player.track?.isLiked == !presses.isMultiple(of: 2))
        #expect(try isLiked(right))
        #expect(player.tracksNotSaved.isEmpty)
    }

    @Test func aLikeThatCannotBeSavedGoesBackAndIsToldForItsTrackAndTheMusicGoesOn() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)
        try folder.run("UPDATE meta SET schema_version = 5")

        player.setLiked(true, of: left.id)
        #expect(player.track?.isLiked == true)
        player.setPulse(.low)
        try await saved(player)
        #expect(player.track?.isLiked == false)
        #expect(player.library.count(of: .favourites) == 0)
        let ofLeft = Unsaved(id: left.id, name: "left", why: .otherVersion(5))
        #expect(player.tracksNotSaved == [ofLeft])
        #expect(player.notSaved == .otherVersion(5))
        #expect(player.isPlaying)
        #expect(try record(second).left.allSatisfy { $0 > 0.1 })

        // One is not hidden by another, nor by what is saved of another.
        player.setLiked(true, of: right.id)
        try await saved(player)
        #expect(player.tracksNotSaved.map(\.name) == ["left", "right"])
        try folder.run("UPDATE meta SET schema_version = 4")
        player.setLiked(true, of: right.id)
        player.setPulse(.off)
        try await saved(player)
        #expect(player.tracksNotSaved == [ofLeft])
        #expect(player.notSaved == nil)

        player.setLiked(true, of: left.id)
        #expect(player.tracksNotSaved.isEmpty)
        try await saved(player)
        #expect(player.tracksNotSaved.isEmpty)
        #expect(try isLiked(left))
    }

    @Test func aTrackOfWhichBothCouldNotBeSavedIsToldOnce() async throws {
        let player = try await open([left, right])
        try folder.run("UPDATE meta SET schema_version = 5")

        player.setLiked(true, of: left.id)
        player.notForMe(left.id)
        try await saved(player)

        #expect(player.tracksNotSaved.map(\.name) == ["left"])
    }

    @Test func whatWasNotSavedIsToldUntilItIsSeen() async throws {
        let player = try await open([left, right])
        try folder.run("UPDATE meta SET schema_version = 5")
        for track in [left, right] { player.setLiked(true, of: track.id) }
        try await saved(player)

        player.noticeSeen()

        #expect(player.tracksNotSaved.isEmpty)
    }

    /// One that is not for me is still known in the web app, in a list of its own.
    @Test func itIsToldOfATrackThatIsNotForMeSinceAndNotOfOneThatWasDeleted() async throws {
        let player = try await open([left, right, both])
        try folder.run("UPDATE meta SET schema_version = 5")
        for track in [left, right] { player.setLiked(true, of: track.id) }
        try await saved(player)
        #expect(Set(player.tracksNotSaved.map(\.name)) == ["left", "right"])

        try folder.run(
            """
            UPDATE meta SET schema_version = 4;
            UPDATE verdicts SET not_for_me_at = '2026-12-26T12:00:00Z' WHERE track = '\(left.id)'
            """)
        try folder.delete(right)
        try await look(player)
        #expect(names(player) == ["both"])
        #expect(player.tracksNotSaved.map(\.name) == ["left"])
    }

    @Test func aLikeThatCannotBeSavedIsOfNoMatterWhenAnotherPressTookItBack() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")

        player.setLiked(true, of: left.id)
        await settle()
        player.setLiked(false, of: left.id)
        try server.commit()
        try await saved(player)

        #expect(player.track?.isLiked == false)
        #expect(player.tracksNotSaved.isEmpty)
    }

    /// The server deletes only what is *not for me*: the other app has made it that just before.
    @Test(arguments: [true, false])
    func aLikeOfATrackThatWasDeletedMeanwhileReadsTheTracksAgain(like: Bool) async throws {
        var one = Self.tone("one", 0.5, 0)
        one.isLiked = !like
        let player = try await open([one, right])
        player.play()
        try await ready(player)
        _ = try record(second)
        try folder.delete(one)

        player.setLiked(like, of: one.id)
        try await saved(player)

        #expect(names(player) == ["right"])
        // It plays on, as on the web, until it is left.
        #expect(player.track?.name == "one")
        #expect(player.track?.isLiked == false)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        // There is no track any more of which it could be told.
        #expect(player.tracksNotSaved.isEmpty)
        let verdicts = "SELECT count(*) FROM verdicts WHERE track = '\(one.id)'"
        #expect(try folder.value(verdicts) == "0")
    }

    @Test func aTrackThatLeavesTheSelectionWithItsLikePlaysOnButCountsNoMore() async throws {
        var (one, other) = (Self.tone("one", 0.5, 0), Self.tone("other", 0, 0.5))
        (one.isLiked, other.isLiked) = (true, true)
        let player = try await open([one, other], selection: "favourites = 1")
        player.play()
        try await ready(player)
        _ = try record(second)

        player.setLiked(false, of: one.id)
        #expect(player.track?.name == "one")
        #expect(player.library.count(of: .favourites) == 1)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        player.next()
        #expect(player.track?.name == "other")
        try await ready(player)
        player.next()
        #expect(player.track?.name == "other")
    }

    @Test func whenNothingMatchedATrackThatDoesByItsLikeIsThere() async throws {
        let player = try await open([left, right], selection: "favourites = 1")
        #expect(player.track == nil)

        player.setLiked(true, of: right.id)

        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
    }

    // MARK: Not for me

    @Test func theCurrentTrackFadesInASecondIntoTheNextAndIsGoneFromTheOrderAndTheHistory()
        async throws
    {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        var heard = try record(second)
        player.next()
        try await ready(player)
        heard = heard + (try record(2 * second))
        #expect(isLevel(heard, 0, 0.5))

        player.notForMe(right.id)
        #expect(player.track?.name == "both")
        #expect(player.fade == 1)
        #expect(player.isPlaying)
        #expect(names(player) == ["left", "both"])
        try await ready(player)
        let fade = try record(second)
        #expect(fade.left[second / 2] > 0.1 && fade.right[second / 2] > 0.4)
        heard = heard + fade + (try record(100))
        #expect(isLevel(heard, 0.3, 0.3))
        #expect(heard.largestStep < click)

        try await saved(player)
        #expect(try isAway(right))
        #expect(names(player) == ["left", "both"])
        player.previous()
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        for _ in 0..<4 {
            player.next()
            #expect(player.track?.name != "right")
        }
        #expect(await start().library.tracks.map(\.name) == ["left", "both"])
    }

    @Test func itGoesAtOnceAlsoWhileTheServerWrites() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")

        player.notForMe(left.id)
        player.notForMe(left.id)
        await settle()
        #expect(player.track?.name == "right")
        #expect(names(player) == ["right"])

        try server.commit()
        try await saved(player)
        #expect(names(player) == ["right"])
        #expect(try isAway(left))
        #expect(try !isAway(right))
    }

    @Test func withNoTrackLeftItFadesOutAndStops() async throws {
        let player = try await open([left])
        player.play()
        try await ready(player)
        var heard = try record(second)

        player.notForMe(left.id)
        #expect(player.track == nil)
        #expect(!player.isPlaying)
        #expect(!player.isBroken)
        #expect(!player.hasPrevious)
        let fade = try record(second)
        #expect(fade.left[second / 2] > 0.2)
        heard = heard + fade + (try record(100))
        #expect(isLevel(heard, 0, 0))
        #expect(heard.largestStep < click)
        try await rested()
        try await saved(player)
        #expect(try isAway(left))
    }

    @Test func whilePausedTheNextTrackIsShownAndStaysPaused() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.pause()
        _ = try record(soft)

        player.notForMe(left.id)
        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
        #expect(try record(5_000).left.allSatisfy { $0 == 0 })

        player.play()
        try await ready(player)
        let after = try record(5_000)
        #expect(after.left.allSatisfy { $0 == 0 })
        #expect(isLevel(after, 0, 0.5))
    }

    @Test func oneThatWaitsForItsTurnGivesWayAndTheCurrentOneIsNotDisturbed() async throws {
        let player = try await open([Self.tone("left", 0.5, 0, seconds: 6), right, both])
        player.play()
        try await ready(player)
        _ = try record(second)

        player.notForMe(right.id)
        #expect(player.track?.name == "left")
        try await ready(player)
        #expect(try record(second).left.allSatisfy { $0 == 0.5 })
        _ = try record(4 * second)
        try await until { player.track?.name == "both" }
        #expect(isLevel(try record(100), 0.3, 0.3))
    }

    @Test func oneThatCannotBeSavedIsInTheLibraryAgainAndIsToldAndTheMusicGoesOn() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)
        try folder.run("UPDATE meta SET schema_version = 5")

        player.notForMe(left.id)
        try await saved(player)

        #expect(names(player) == ["left", "right", "both"])
        #expect(
            player.tracksNotSaved == [Unsaved(id: left.id, name: "left", why: .otherVersion(5))])
        #expect(player.track?.name == "right")
        #expect(player.isPlaying)
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0, 0.5))

        // It is at its old place in the history.
        player.previous()
        #expect(player.track?.name == "left")
        #expect(!player.hasPrevious)
        player.next()
        #expect(player.track?.name == "right")
        player.next()
        #expect(player.track?.name == "both")
    }

    /// Of those that had played before and are not the current one too.
    @Test func oneThatWasPlayedBeforeIsBackInTheHistory() async throws {
        let player = try await open([left, right, both])
        player.next()
        player.next()
        try folder.run("UPDATE meta SET schema_version = 5")
        player.notForMe(right.id)
        player.previous()
        #expect(player.track?.name == "left")
        player.next()
        try await saved(player)

        #expect(player.track?.name == "both")
        player.previous()
        #expect(player.track?.name == "right")
    }

    @Test func theOnlyTrackPlaysAgainWhenThatCannotBeSaved() async throws {
        let player = try await open([left])
        player.play()
        try await ready(player)
        var heard = try record(second)
        try folder.run("UPDATE meta SET schema_version = 5")

        player.notForMe(left.id)
        try await saved(player)

        #expect(player.track?.name == "left")
        try await until { player.isPlaying }
        try await ready(player)
        heard = heard + (try record(2 * second))
        #expect(isLevel(heard, 0.5, 0))
        #expect(heard.largestStep < click)
        #expect(player.tracksNotSaved.map(\.name) == ["left"])
    }

    /// What can pause it while the save waits for the server.
    enum Pause: CaseIterable {
        case press, sleep, unplugDuringTheFade, unplugAfterIt
    }

    @Test(arguments: Pause.allCases)
    func theOnlyTrackStaysPausedWhenAPauseCameBeforeThatCouldNotBeSaved(pause: Pause) async throws {
        recorder.loudspeakers.chosen = TestLoudspeakers.headphones
        let player = try await open([left])
        player.play()
        try await ready(player)
        _ = try record(second)
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        #expect(player.isSaving)

        switch pause {
        case .press: player.pause()
        case .sleep: player.pauseAtOnce()
        case .unplugDuringTheFade:
            _ = try record(second / 2)
            recorder.loudspeakers.unplug(TestLoudspeakers.headphones)
        case .unplugAfterIt:
            _ = try record(second + 100)
            try await rested()
            recorder.loudspeakers.unplug(TestLoudspeakers.headphones)
        }
        await settle()
        try server.commit()
        try await saved(player)
        await settle()

        #expect(player.track?.name == "left")
        #expect(!player.isPlaying)
        try await rested()
        #expect(recorder.loudspeakers.connected == [TestLoudspeakers.headphones])
        player.play()
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0.5, 0))
    }

    @Test func theOnlyTrackStaysPausedWhenThatCannotBeSaved() async throws {
        let player = try await open([left])
        try folder.run("UPDATE meta SET schema_version = 5")

        player.notForMe(left.id)
        try await saved(player)

        #expect(player.track?.name == "left")
        #expect(!player.isPlaying)
    }

    // What plays after a refusal: `docs/design/spec.md`, section 2.

    /// `left` plays, and then is not for me while the server writes, which has the save refused. No other can
    /// be played by then, and the music has stopped.
    private func stopped(_ others: [TestTrack]) async throws -> (Player, MusicFolder.Connection) {
        let player = try await open([left] + others)
        player.play()
        try await ready(player)
        _ = try record(second)
        for track in others { try takeAway(track) }
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        // The next one was read already.
        for _ in others where player.isPlaying { player.next() }
        try await until { player.isBroken }
        #expect(!player.isPlaying && player.isSaving)
        return (player, server)
    }

    @Test func whenNoOtherCanBePlayedItPlaysAgainFromItsStart() async throws {
        let (player, server) = try await stopped([right, both])
        try server.commit()
        try await saved(player)
        try await until { player.isPlaying }
        #expect(player.track?.name == "left")
        #expect(!player.isBroken)
        try await ready(player)
        #expect(player.place == 0)
        #expect(isLevel(try record(second + 100), 0.5, 0))
    }

    /// The second refusal comes while the first track is still on its way from the disk.
    @Test func ofTwoThatAreRefusedTogetherTheOneThatPlayedFirstPlaysAgain() async throws {
        let player = try await open([left, right])
        player.play()
        try await ready(player)
        _ = try record(second)
        files.held = ["left"]
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        #expect(player.track?.name == "right" && player.isPlaying)
        player.notForMe(right.id)
        #expect(player.track == nil && !player.isPlaying)

        try server.commit()
        try await saved(player)
        #expect(Set(player.tracksNotSaved.map(\.name)) == ["left", "right"])
        files.held = []
        try await until { player.isPlaying }
        #expect(player.track?.name == "left")
        try await ready(player)
        #expect(isLevel(try record(2 * second), 0.5, 0))
    }

    /// Whatever was pressed meanwhile, but for Pause.
    enum Press: CaseIterable { case next, seek, like, notForMe }

    @Test(arguments: Press.allCases)
    func soItDoesWhenThisWasPressedSinceTheMusicHadStopped(press: Press) async throws {
        let (player, server) = try await stopped([right, both])
        switch press {
        case .next: player.next()
        case .seek: player.seek(to: 5)
        case .like: player.setLiked(true, of: right.id)
        case .notForMe: player.notForMe(try #require(player.track).id)
        }
        try await until { player.isOpen }
        #expect(!player.isPlaying)
        try server.commit()
        try await saved(player)
        try await until { player.isPlaying }
        #expect(player.track?.name == "left")
    }

    @Test func afterAPauseItOnlyIsTheCurrentOneAgain() async throws {
        let (player, server) = try await stopped([right, both])
        player.pause()
        try server.commit()
        try await saved(player)
        try await until { player.track?.name == "left" && player.isOpen }
        await settle()
        #expect(!player.isPlaying)
        #expect(!player.isBroken)
    }

    /// Nobody wants it silent any more then, though there is no track to play yet.
    @Test func playAfterThePauseCountsToo() async throws {
        let player = try await open([left])
        player.play()
        try await ready(player)
        _ = try record(second)
        player.pause()
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        player.play()
        #expect(player.track == nil && !player.isPlaying)
        try server.commit()
        try await saved(player)
        try await until { player.isPlaying }
        #expect(player.track?.name == "left")
    }

    /// Another that can be played by then is not started.
    @Test func anotherWhoseFileIsThereAgainWaitsForPlay() async throws {
        let (player, server) = try await stopped([right])
        try bringBack(right)
        try server.commit()
        try await saved(player)
        try await until { player.isOpen && !player.isBroken }
        await settle()
        #expect(player.track?.name == "right")
        #expect(!player.isPlaying)
        while player.hasPrevious { player.previous() }
        #expect(player.track?.name == "left")
        try await until { player.isOpen }
        #expect(!player.isPlaying)
    }

    @Test func aTrackOfAnotherSelectionWaitsForPlay() async throws {
        let steady = Self.tone("steady", 0, 0.5, mood: "Steady")
        let player = try await open([left, steady], selection: "mood = 'Calm'")
        player.play()
        try await ready(player)
        _ = try record(second)
        let server = try folder.beginWriting("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        #expect(player.track == nil && !player.isPlaying)
        player.choose(.tracks(mood: "Steady"))
        #expect(player.track?.name == "steady")
        try server.commit()
        try await saved(player)
        try await until { player.isOpen }
        await settle()

        #expect(player.track?.name == "steady")
        #expect(!player.isPlaying)
        player.previous()
        #expect(player.track?.name == "left")
    }

    /// Only the answer was lost, or the other app has said so since.
    @Test func oneThatTheLibraryHasAsNotForMeAfterAllGoesAndIsNotTold() async throws {
        let player = try await open([left, right, both])
        player.play()
        try await ready(player)
        _ = try record(second)
        try folder.run("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        try await saved(player)
        player.previous()
        #expect(player.track?.name == "left" && player.isPlaying)
        #expect(player.tracksNotSaved.map(\.name) == ["left"])

        try folder.run(
            """
            UPDATE meta SET schema_version = 4;
            UPDATE verdicts SET not_for_me_at = '2026-12-26T12:00:00Z' WHERE track = '\(left.id)'
            """)
        try await look(player)
        #expect(player.track?.name == "right")
        #expect(player.isPlaying && !player.hasPrevious)
        #expect(names(player) == ["right", "both"])
        #expect(player.tracksNotSaved.isEmpty)
    }

    /// The other app was first, and that was read before the refusal.
    @Test func oneThatTheLibraryHasNoMoreByTheRefusalStaysOut() async throws {
        let player = try await open([left, right, both])
        try folder.run(
            "UPDATE verdicts SET not_for_me_at = '2026-12-26T12:00:00Z' WHERE track = '\(left.id)'")
        try await look(player)
        #expect(player.track?.name == "left")
        try folder.run("UPDATE meta SET schema_version = 5")
        player.notForMe(left.id)
        try await saved(player)
        #expect(player.track?.name == "right")
        #expect(!player.hasPrevious)
        #expect(player.tracksNotSaved.isEmpty)
    }

    /// It is gone, as was wanted, and more than that.
    @Test func oneThatWasDeletedMeanwhileIsGoneAndNothingIsTold() async throws {
        let player = try await open([left, right, both])
        try folder.delete(left)
        try folder.delete(both)

        player.notForMe(left.id)
        try await saved(player)

        #expect(names(player) == ["right"])  // the tracks were read again
        #expect(player.track?.name == "right")
        #expect(player.tracksNotSaved.isEmpty)
    }

    @Test func aTrackThatIsNotForMeWhileItsLikeIsOnItsWayKeepsTheLike() async throws {
        let player = try await open([left, right])
        let server = try folder.beginWriting("UPDATE player SET mood = NULL")
        player.setLiked(true, of: left.id)
        player.notForMe(left.id)
        try server.commit()
        try await saved(player)

        #expect(names(player) == ["right"])
        #expect(try isLiked(left) && isAway(left))
        #expect(player.tracksNotSaved.isEmpty)
    }

    // MARK: Before the app ends

    @Test func theAppCanWaitUntilAllThatWasPressedIsSaved() async throws {
        let player = try await open([left, right, both])
        await player.saved()  // nothing was pressed yet

        player.setLiked(true, of: left.id)
        player.notForMe(right.id)
        player.choose(.favourites)
        for pulse in PulseStrength.allCases { player.setPulse(pulse) }
        #expect(player.isSaving)
        await player.saved()
        #expect(!player.isSaving)

        #expect(try folder.value("SELECT liked FROM verdicts WHERE track = '\(left.id)'") == "1")
        #expect(
            try folder.value(
                "SELECT count(*) FROM verdicts WHERE not_for_me_at IS NOT NULL AND track = '\(right.id)'"
            ) == "1")
        #expect(
            try folder.value("SELECT favourites || pulse FROM player, moods WHERE name = 'Calm'")
                == "1High")
    }

    @Test func itDoesNotWaitForWhatCannotBeSaved() async throws {
        let player = try await open([left, right])
        try folder.run("UPDATE meta SET schema_version = 5")
        player.setLiked(true, of: left.id)
        player.setPulse(.high)
        await player.saved()
        #expect(player.tracksNotSaved.map(\.name) == ["left"])
    }
}
