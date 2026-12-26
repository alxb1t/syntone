import Foundation
import Synchronization
import Testing

@testable import SyntoneKit

/// The stage as the app uses it: the audio thread plays, while another thread gives it tracks, takes
/// them back and empties it, and a third one reads.
@Suite struct StageTests {
    @Test func threeThreadsAtOnceLoseNoTrackAndLeaveNoneBehind() async throws {
        let folder = try MusicFolder()
        let file = folder.url.appending(path: "a.flac")
        try Noise(frames: 20_000, level: 0.1).write(to: file)
        let stage = Stage()
        stage.isOn = true
        let isOver = Atomic(false)
        let choose = chance(1)
        var voices: [Voice] = []

        try await withThrowingTaskGroup { group in
            group.addTask {
                var (left, right) = (
                    [Float](repeating: 0, count: 512), [Float](repeating: 0, count: 512)
                )
                while !isOver.load(ordering: .relaxed) { stage.render(&left, &right, 512) }
            }
            group.addTask {
                while !isOver.load(ordering: .relaxed) { stage.feed() }
            }
            defer { isOver.store(true, ordering: .relaxed) }

            for _ in 0..<300 {
                let voice = try await Voice.open(file)
                voices.append(voice)
                switch choose(0..<6) {
                case 0, 1: stage.start(voice, fade: choose(0..<2_000))
                case 2, 3: stage.queue(voice, late: choose(0..<2_000))
                case 4:
                    stage.queue(voice)
                    if stage.takeBack(voice) { stage.start(voice) }
                default:
                    stage.isOn.toggle()
                    stage.empty(in: choose(0..<2_000))
                    stage.start(voice)
                }
            }
            stage.isOn = true
            while !voices.allSatisfy({ $0.isOver }) { await Task.yield() }
        }

        #expect(!stage.isBusy)
        #expect(try #require(voices.last).played > 0)
        withExtendedLifetime(folder) {}
    }
}
