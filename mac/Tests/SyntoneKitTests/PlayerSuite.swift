import Foundation
import Testing

@testable import SyntoneKit

/// For tests that play: a music folder, and a player whose sound, time and chance they have in hand.
///
/// Nothing sounds but what a test records, so between two recordings a track has all the time to come.
@MainActor class PlayerSuite {
    let soft = Stage.soft
    let second = 48_000
    let folder: MusicFolder
    let recorder: Recorder
    let time = TestTime()
    let files = Files()
    /// Called whenever a next track is chosen.
    var onChoice: () -> Void = {}

    /// What the player has told the log of the Mac: which track could not be played, and why.
    private(set) var logged: [(track: String, fault: any Error)] = []

    /// The tracks stand still, each at a level of its own: a step from one sample to the next is made by
    /// the player.
    let left = PlayerSuite.tone("left", 0.5, 0)
    let right = PlayerSuite.tone("right", 0, 0.5)
    let both = PlayerSuite.tone("both", 0.3, 0.3)

    /// A minute, and each ten seconds of it at a level of their own, from 0.1 to 0.6 on the left: the
    /// sound tells where the track is.
    static let stairs = TestTrack(
        name: "stairs",
        sound: (2...6).reduce(Noise(frames: 480_000, level: 0.1, right: 0)) {
            $0 + Noise(frames: 480_000, level: 0.1 * Float($1), right: 0)
        })

    init() throws {
        folder = try MusicFolder()
        recorder = Recorder(time: time.time)
    }

    static func tone(
        _ name: String, _ left: Float, _ right: Float, seconds: Double = 60,
        category: String = "Electronic", mood: String = "Calm", id: String? = nil
    ) -> TestTrack {
        TestTrack(
            name: name, category: category, mood: mood,
            sound: Noise(frames: Int(seconds * 48_000), level: left, right: right), ownID: id)
    }

    /// Reads the tracks, and those that a test holds back only once it lets them go.
    @MainActor final class Files {
        var held: Set<String> = []
        private(set) var asked: [String] = []
        private var opened: [(track: String, voice: () -> Voice?)] = []
        private var underway = 0

        /// All that were asked for are open.
        var isOpen: Bool { underway == 0 }

        /// So many times the player still holds this track.
        func kept(_ track: String) -> Int {
            opened.count { $0.track == track && $0.voice() != nil }
        }

        func open(
            _ track: Track, at place: Double, beats: [Double], in folder: URL
        ) async throws -> Voice {
            asked.append(track.name)
            underway += 1
            defer { underway -= 1 }
            while held.contains(track.name) { try await Task.sleep(for: .milliseconds(2)) }
            let voice = try await Voice.open(
                LibraryFile(in: folder).audio(of: track), at: place, beats: beats)
            opened.append((track.name, { [weak voice] in voice }))
            return voice
        }
    }

    /// The tracks have their turns in this order, round after round. Another selection can be saved, as
    /// SQL, and a pulse, for all moods.
    func open(
        _ tracks: [TestTrack], selection: String? = nil, pulse: PulseStrength = .off,
        played: Duration = .zero
    ) async throws -> Player {
        try folder.addLibrary(of: tracks)
        if let selection { try folder.run("UPDATE player SET \(selection)") }
        try folder.run("UPDATE moods SET pulse = '\(pulse.rawValue)'")
        return await start(played: played)
    }

    func start(played: Duration = .zero) async -> Player {
        let player = player(played: played)
        await player.load()
        return player
    }

    /// It has not read the library yet.
    func player(played: Duration = .zero) -> Player {
        // The tests share the main thread, so one that holds the database may have to wait for the others.
        Player(
            library: LibraryFile(in: folder.url, patience: 60), output: recorder.output,
            defaults: folder.defaults,
            time: time.time, played: played,
            // A track may still be on its way to the player when the test is over, and the suite is gone.
            choose: { [weak self] in
                self?.onChoice()
                return $0.lowerBound
            },
            open: { [files, folder] in
                try await files.open($0, at: $1, beats: $2, in: folder.url)
            },
            log: { [weak self] in self?.logged.append(($0, $1)) })
    }

    private func away(_ track: TestTrack) -> URL { folder.url.appending(path: "\(track.id).away") }

    /// Its file is not there, until it is brought back.
    func takeAway(_ track: TestTrack) throws {
        try FileManager.default.moveItem(at: folder.audio(of: track), to: away(track))
    }

    func bringBack(_ track: TestTrack) throws {
        try FileManager.default.moveItem(at: away(track), to: folder.audio(of: track))
    }

    /// The tracks that can be played, by their names.
    func names(_ player: Player) -> [String] { player.library.tracks.map(\.name) }

    /// What was pressed is saved, or was refused.
    func saved(_ player: Player) async throws { try await until { !player.isSaving } }

    /// Lets so much time pass that the player has looked once more for what the other app wrote. That is
    /// never long.
    func look(_ player: Player) async throws {
        try await until { time.isAwaited(within: .seconds(3)) }
        let looks = player.looks
        time.pass(.seconds(3))
        try await until { player.looks > looks }
    }

    /// The current track sounds with the next sample, and the next one waits for its end.
    func ready(_ player: Player) async throws { try await until { player.isReady } }

    /// The sound has gone out, and the loudspeakers rest.
    func rested() async throws {
        try await until {
            _ = try record(soft)
            return !recorder.isRunning
        }
    }

    /// All that was recorded, left and right.
    struct Heard {
        var left: [Float] = []
        var right: [Float] = []

        /// The levels at the end.
        var levels: [Float] { [left.last ?? 0, right.last ?? 0] }

        var largestStep: Float { max(left.largestStep, right.largestStep) }

        var quietest: Float { zip(left, right).map(max).min() ?? 0 }

        static func + (one: Heard, next: Heard) -> Heard {
            Heard(left: one.left + next.left, right: one.right + next.right)
        }
    }

    func record(_ frames: Int) throws -> Heard {
        let (left, right) = try recorder.record(frames)
        return Heard(left: left, right: right)
    }

    /// The largest step that is no click: the way from silence to a level of 0.5 in 20 ms makes one of
    /// 0.0008.
    let click: Float = 0.001

    func isLevel(_ heard: Heard, _ left: Float, _ right: Float) -> Bool {
        abs(heard.levels[0] - left) < 1e-4 && abs(heard.levels[1] - right) < 1e-4
    }
}
