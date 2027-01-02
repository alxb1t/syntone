import Foundation
import Testing

@testable import SyntoneKit

@MainActor @Suite struct PlayerTests {
    let soft = Stage.soft
    let folder: MusicFolder
    let recorder: Recorder
    /// Of the one track in the library, whose end begins at 100,000.
    let noise = Noise(frames: 200_000, isLoud: true)
    var audio: URL { folder.url.appending(path: "library/20260301-090200-classical.flac") }

    init() throws {
        folder = try MusicFolder()
        recorder = Recorder()
        try folder.addLibrary()
        // Neither its pulse nor its loudness changes what is heard, if a test does not say so.
        try folder.run(
            """
            DELETE FROM tracks WHERE id <> '20260301-090200-classical';
            UPDATE tracks SET loudness = -16;
            UPDATE player SET category = NULL;
            UPDATE moods SET pulse = 'Off'
            """)
        try noise.write(to: audio)
    }

    private func make() -> Player {
        Player(
            library: LibraryFile(in: folder.url), output: recorder.output, defaults: folder.defaults
        )
    }

    private func opened() async -> Player {
        let player = make()
        await player.load()
        return player
    }

    @Test func itOpensPausedAndNamesATrackOfTheLibrary() async throws {
        let player = await opened()

        #expect(player.track?.name == "Rain on the roof")
        #expect(!player.isPlaying)
        #expect(!recorder.isRunning)
    }

    @Test func aPressPlaysTheTrackAndAnotherPausesIt() async throws {
        let player = await opened()

        player.play()
        #expect(player.isPlaying)
        try await until { recorder.isRunning }
        let first = try recorder.record(10_000).left
        player.pause()
        #expect(!player.isPlaying)
        let paused = try recorder.record(5_000).left
        player.play()
        let second = try recorder.record(10_000).left

        #expect(first[soft...] == noise.left[soft..<10_000])
        #expect(paused[soft...].allSatisfy { $0 == 0 })
        let from = 10_000 + soft
        #expect(second[soft...].elementsEqual(noise.left[(from + soft)..<(from + 10_000)]))
    }

    @Test func pausedBeforeTheTrackIsReadItStaysSilentUntilTheNextPress() async throws {
        let player = await opened()

        player.play()
        player.pause()
        try await until { player.isOpen }
        #expect(!player.isPlaying)
        #expect(try recorder.record(5_000).left.allSatisfy { $0 == 0 })

        player.play()
        #expect(try recorder.record(5_000).left[soft...] == noise.left[soft..<5_000])
    }

    @Test func aTrackWithoutItsFileIsToldAndCanBeTriedAgain() async throws {
        let away = folder.url.appending(path: "away.flac")
        try FileManager.default.moveItem(at: audio, to: away)
        let player = await opened()

        player.play()
        try await until { player.isBroken }
        #expect(!player.isPlaying)
        #expect(!recorder.isRunning)

        try FileManager.default.moveItem(at: away, to: audio)
        player.play()
        #expect(!player.isBroken)
        try await until { recorder.isRunning }
        #expect(player.isPlaying)
    }

    @Test func withoutALibraryThereIsNothingToPlayAndThatIsTold() async throws {
        try FileManager.default.removeItem(at: folder.database)

        let player = await opened()
        #expect(player.isLoaded)
        #expect(player.track == nil)
        #expect(player.refusal == .noLibrary(in: folder.url.path))

        player.play()
        #expect(!player.isPlaying)
    }

    @Test func aLibraryOfAnotherVersionIsToldAndNothingPlays() async throws {
        try folder.run("UPDATE meta SET schema_version = 5")

        let player = await opened()
        #expect(player.refusal == .otherVersion(5))
        #expect(player.track == nil)

        player.play()
        #expect(!player.isPlaying)
    }

    /// What the track is multiplied by at each sample, once it has come in.
    private func gains(_ player: Player, frames: Int) async throws -> [Double] {
        player.play()
        try await until { recorder.isRunning }
        let left = try recorder.record(frames).left
        return left[soft...].gains(over: noise.left[soft...])
    }

    @Test func aQuietTrackIsTurnedUpToTheLoudnessThatAllHave() async throws {
        try folder.run("UPDATE tracks SET loudness = -22")

        let gains = try await gains(await opened(), frames: 5_000)

        #expect(gains.allSatisfy { abs(20 * log10($0) - 6) < 0.000_1 })
    }

    @Test func theVolumeIsFullUntilItIsSetAndIsKept() async throws {
        let player = await opened()
        #expect(player.volume == 100)

        player.setVolume(50)
        #expect(player.volume == 50)

        // The app is started again.
        let next = await opened()
        #expect(next.volume == 50)
        let gains = try await gains(next, frames: 5_000)
        #expect(gains.allSatisfy { abs($0 - 0.25) < 1e-6 })
    }

    /// `-volume 0`: macOS puts it before the one that is kept, as a text.
    @Test func theVolumeOfTheCommandLineIsAText() async throws {
        folder.defaults.set("0", forKey: "volume")

        let player = await opened()

        #expect(player.volume == 0)
        #expect(try await gains(player, frames: 5_000).allSatisfy { $0 == 0 })
    }

    @Test(arguments: ["loud", "-1", "101", "nan"])
    func whatIsNoVolumeIsNotTaken(kept: String) async throws {
        folder.defaults.set(kept, forKey: "volume")

        #expect(await opened().volume == 100)
    }

    /// The gain of a track with these beats from its first sample on, once it has come in.
    private func pulse(_ beats: [Double], _ strength: PulseStrength, frames: Int) -> [Double] {
        var pulse = Pulse(beats: beats)
        return (soft..<frames).map {
            pulse.gain(at: Double($0) / Sound.rate, depth: strength.depth)
        }
    }

    /// That of the mood of the track.
    private func saved() throws -> String? {
        try folder.value("SELECT pulse FROM moods WHERE name = 'Calm'")
    }

    @Test func itPulsesOnTheBeatsOfTheTrackAsStrongAsItsMoodDoes() async throws {
        try folder.run("UPDATE moods SET pulse = 'High' WHERE name = 'Calm'")
        let player = await opened()
        #expect(player.pulse == .high)
        let beats = try await LibraryFile(in: folder.url).beats(of: try #require(player.track))
        #expect(beats.count == 20)

        let gains = try await gains(player, frames: 90_000)

        #expect(zip(gains, pulse(beats, .high, frames: 90_000)).allSatisfy { abs($0 - $1) < 1e-6 })
    }

    @Test func anotherStrengthIsHeardAtOnceAndSaved() async throws {
        let player = await opened()
        #expect(player.pulse == .off)
        #expect(try await gains(player, frames: 10_000).allSatisfy { $0 == 1 })

        player.setPulse(.medium)

        #expect(player.pulse == .medium)
        let left = try recorder.record(48_000).left
        let gains = left.gains(over: noise.left[10_000...])
        #expect(abs(try #require(gains.min()) - 0.5) < 0.000_1)
        try await until { try saved() == "Medium" }
        #expect(player.notSaved == nil)
        #expect(await opened().pulse == .medium)  // the app is started again
    }

    @Test func ofQuickPressesTheLastIsSaved() async throws {
        let player = await opened()

        for strength in [PulseStrength.high, .low, .medium, .high, .low] {
            player.setPulse(strength)
            await Task.yield()
        }

        try await until { !player.pulses.isSaving }
        #expect(try saved() == "Low")
        #expect(player.pulse == .low)
    }

    @Test func aStrengthThatIsNotSavedIsToldAndTheMusicGoesOn() async throws {
        let player = await opened()
        _ = try await gains(player, frames: 10_000)
        try folder.run("UPDATE meta SET schema_version = 5")

        player.setPulse(.high)
        try await until { player.notSaved != nil }

        #expect(player.notSaved == .otherVersion(5))
        #expect(try saved() == "Off")
        #expect(player.isPlaying)
        #expect(player.pulse == .off)  // again as the library has it, and so it is heard
        let heard = try recorder.record(10_000).left
        #expect(heard.gains(over: noise.left[10_000...]).allSatisfy { $0 == 1 })

        try folder.run("UPDATE meta SET schema_version = 4")
        player.setPulse(.low)
        try await until { player.notSaved == nil }
        #expect(try saved() == "Low")
    }

    @Test func withoutATrackThereIsNoMoodToSetTheStrengthOf() async throws {
        let player = make()
        player.setPulse(.high)
        await player.load()

        #expect(player.pulse == .off)
        #expect(!player.isSaving)
        #expect(try saved() == "Off")
    }

    @Test func withoutALibraryThePulseIsMedium() async throws {
        try FileManager.default.removeItem(at: folder.database)

        #expect(await opened().pulse == .medium)
    }
}
