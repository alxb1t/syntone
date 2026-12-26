import Foundation
import Testing

@testable import SyntoneKit

@MainActor @Suite struct PlayerTests {
    let soft = Stage.soft
    let folder: MusicFolder
    let recorder: Recorder
    /// Of the one track in the library: 2 seconds.
    let noise = Noise(frames: 96_000)
    var audio: URL { folder.url.appending(path: "library/20260301-090200-classical.flac") }

    init() throws {
        folder = try MusicFolder()
        recorder = try Recorder()
        try folder.addLibrary()
        try folder.run("DELETE FROM tracks WHERE id <> '20260301-090200-classical'")
        try noise.write(to: audio)
    }

    private func opened() async -> Player {
        let player = Player(library: LibraryFile(in: folder.url), output: recorder.output)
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
        try await until { !player.isOpening }
        #expect(!player.isPlaying)
        #expect(try recorder.record(5_000).left.allSatisfy { $0 == 0 })

        player.play()
        #expect(try recorder.record(5_000).left[soft...] == noise.left[soft..<5_000])
    }

    @Test func atItsEndItStopsAndTheNextPressPlaysItFromTheStart() async throws {
        let player = await opened()
        player.play()
        try await until { recorder.isRunning }

        _ = try recorder.record(100_000)
        try await until { !player.isPlaying }
        _ = try recorder.record(soft)
        try await until { !recorder.isRunning }

        player.play()
        try await until { recorder.isRunning }
        #expect(try recorder.record(10_000).left[soft...] == noise.left[soft..<10_000])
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

    @Test func anEmptyLibraryHasNothingToPlay() async throws {
        try FileManager.default.removeItem(at: folder.database)

        let player = await opened()
        #expect(player.isLoaded)
        #expect(player.track == nil)
        #expect(player.refusal == nil)

        player.play()
        #expect(!player.isPlaying)
    }

    @Test func aLibraryOfAnotherVersionIsToldAndNothingPlays() async throws {
        try folder.run("UPDATE meta SET schema_version = 4")

        let player = await opened()
        #expect(player.refusal == .otherVersion(4))
        #expect(player.track == nil)

        player.play()
        #expect(!player.isPlaying)
    }
}
