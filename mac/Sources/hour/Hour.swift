import AVFoundation
import CoreAudio
import Foundation
import SyntoneKit

/// Plays a library of its own through the code of the app and the real loudspeakers, at volume 0, while
/// the Mac is busy, and tells whether anything was missing in the sound or left in the memory.
/// `mac/hour.sh` starts it; `mac/README.md` says how to read what it prints.
@main struct Hour {
    struct Options {
        var folder = URL(filePath: "/")
        var log = URL(filePath: "/dev/null")
        var minutes = 60.0
        /// A fault that is made up, to see that the run fails: `hole`, `leak`, `pause` or `gap`.
        var fault = ""
        var music: URL { folder.appending(path: "music") }
        /// Of the longest track, in seconds: 5 minutes at most, as of real ones, and in a short run so
        /// much less that two of them can end by themselves.
        var longest: Double { min(300, minutes * 60 / 3) }

        init(_ arguments: [String]) {
            for (name, value) in zip(arguments, arguments.dropFirst()) {
                switch name {
                case "--folder": folder = URL(filePath: value)
                case "--log": log = URL(filePath: value)
                case "--minutes": minutes = max(1, Double(value) ?? minutes)
                case "--fault": fault = value
                default: break
                }
            }
        }
    }

    static func main() async throws {
        let arguments = CommandLine.arguments
        if arguments.count == 3, arguments[1] == Busy.argument {
            Busy.run(in: URL(filePath: arguments[2]))
        }
        let options = Options(arguments)
        // In a process of its own, so that what it takes in memory is not counted.
        if arguments.contains("--make") {
            print("making \(SampleLibrary.count) tracks of up to \(Int(options.longest)) seconds")
            return try await SampleLibrary.make(
                in: options.music, schema: options.folder.appending(path: "library.sql"),
                longest: options.longest)
        }
        let run = try Run(options)
        let faults = await run.play()
        exit(faults.isEmpty ? 0 : 1)
    }
}

/// One run, from the first press of Play to the verdict.
@MainActor final class Run {
    private let options: Hour.Options
    private let log: FileHandle
    private let clock = ContinuousClock()
    private var engine: AVAudioEngine? = AVAudioEngine()
    private let probe = Probe()
    private let voices = Voices()
    private var output: Output?
    private var player: Player?
    private var memory = Memory()
    private var wall = Wall()
    /// Where the sound went at the last start of the engine.
    private var way: Way?
    /// Play was pressed, and the engine has not started since.
    private var isPressed = false
    /// When Pause was pressed, by the clock of the Mac, until the engine starts again.
    private var pausedAt: Double?
    /// The longest time from Play to the first sound that was asked for, in seconds.
    private var longestStart = 0.0
    private var playedAt: Double?
    /// Of the late renders so many are no fault.
    private var forgiven = 0
    /// What is wrong, each once.
    private var faults: [String] = []

    /// All that were opened, without holding them.
    @MainActor final class Voices {
        private var opened: [() -> Voice?] = []
        private var kept: [Voice] = []
        var isLeaking = false
        /// The second one takes so long to open, in seconds.
        var late: Double?

        var living: Int {
            opened.removeAll { $0() == nil }
            return opened.count
        }
        private(set) var count = 0

        func open(_ track: Track, _ file: URL) async throws -> Voice {
            count += 1
            if count == 2, let late { try await Task.sleep(for: .seconds(late)) }
            let voice = try await Voice.open(file, beats: track.beats, loudness: track.loudness)
            opened.append { [weak voice] in voice }
            if isLeaking { kept.append(voice) }
            return voice
        }
    }

    init(_ options: Hour.Options) throws {
        self.options = options
        FileManager.default.createFile(atPath: options.log.path, contents: nil)
        log = try FileHandle(forWritingTo: options.log)
    }

    private func say(_ line: String) {
        print(line)
        fflush(stdout)
        try? log.write(contentsOf: Data((line + "\n").utf8))
    }

    private func fail(_ why: String) {
        if faults.contains(why) { return }
        faults.append(why)
        say("  fault: \(why)")
    }

    /// Gives what is wrong.
    func play() async -> [String] {
        do {
            let busy = try Busy.start(in: options.folder)
            defer { busy.terminate() }
            try await listen()
            if !busy.isRunning { fail("the load on the Mac has ended by itself") }
        } catch {
            fail("it could not run: \(error)")
        }
        await letGo()
        say(faults.isEmpty ? "PASS" : "FAIL: \(faults.joined(separator: "; "))")
        return faults
    }

    // MARK: Play and Pause, and what comes without them

    private func pressPlay() {
        (isPressed, playedAt) = (true, Probe.now())
        player?.play()
    }

    private func pressPause() {
        pausedAt = Probe.now()
        player?.pause()
    }

    /// The engine is about to start: after a press of Play, or because the loudspeakers are others now, or
    /// have another rate. When there was no reason, the wait for it counts as sound that is missing.
    private func engineStarts(at rate: Double) {
        let now = Way.now
        // Without one since the last start it is only tried again.
        if probe.stretch != nil {
            if isPressed || now != way {
                endStretch()
            } else {
                fail("the engine stopped and started by itself, on the same loudspeakers")
            }
        }
        (way, isPressed, pausedAt) = (now, false, nil)
        probe.begin(at: rate)
    }

    /// Only while the engine rests.
    private func endStretch() {
        guard let stretch = probe.stretch else { return }
        wall.add(stretch, until: pausedAt)
        probe.endStretch()
    }

    /// Nobody has pressed Pause. That is right when the headphones are gone, which macOS may tell a little
    /// later.
    private func hasPausedByItself() async throws {
        let end = clock.now + .seconds(3)
        while !Way.isPauseRight(before: way, now: .now, isThere: way?.isThere ?? false) {
            if clock.now > end {
                return fail("it paused by itself, and the sound still goes where it went")
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        say("  headphones were unplugged or switched off, and it paused: on without them")
    }

    // MARK: The run

    /// What is pressed during one turn of a track, at which second of it.
    private struct Plan {
        let pause: Double?
        let next: Double?
    }

    /// Of three tracks one plays to its end, so that it goes over into the next by itself.
    private func plan(for turn: Int, length: Double) -> Plan {
        switch turn % 3 {
        case 1: Plan(pause: min(10, length / 5), next: min(40, length / 2))
        case 2: Plan(pause: nil, next: min(25, length / 3))
        default: Plan(pause: turn % 2 == 0 ? nil : length / 2, next: nil)
        }
    }

    private func listen() async throws {
        voices.isLeaking = options.fault == "leak"
        voices.late = options.fault == "hole" ? options.longest + 3 : nil
        guard let engine else { return }
        let library = LibraryFile(in: options.music)
        let output = Output(engine: engine)
        probe.watch(engine)
        output.onStart = { [weak self, unowned engine] in
            self?.engineStarts(at: engine.outputNode.outputFormat(forBus: 0).sampleRate)
        }
        if let device = try? AudioHardwareSystem.shared.defaultOutputDevice {
            probe.watchOverloads(of: device.id)
        }
        let defaults = UserDefaults(suiteName: options.folder.appending(path: "defaults").path)!
        defaults.set(0.0, forKey: "volume")
        let player = Player(
            library: library, output: output, defaults: defaults, time: .system,
            open: { [voices] in try await voices.open($0, library.audio(of: $0)) })
        (self.output, self.player) = (output, player)
        await player.load()
        guard player.volume == 0 else { return fail("the volume is not 0") }

        say(
            "\(Busy.cores) of \(ProcessInfo.processInfo.activeProcessorCount) cores and the disk are"
                + " kept busy, for \(options.minutes.formatted()) minutes")
        let began = clock.now
        let end = began + .seconds(options.minutes * 60)
        let warm = began + .seconds(Memory.warmUp(options.minutes * 60))
        var fault = options.fault
        pressPlay()

        var (reached, turns, minute): (Set<String>, Int, Int) = ([], 0, 0)
        var (most, late) = (0, 0)
        while clock.now < end, let track = player.track {
            reached.insert(track.id)
            turns += 1
            if turns == SampleLibrary.count, reached.count < turns {
                fail("\(turns - reached.count) tracks were not reached in the first round")
            }
            var plan = plan(for: turns - 1, length: track.length)
            // The clock of the turn stands still during a pause.
            var turn = clock.now
            var lastPlace = (at: clock.now, place: -1.0)
            while clock.now < end, player.track?.id == track.id {
                try await Task.sleep(for: .milliseconds(200))
                if clock.now > warm { memory.add(Memory.now) }
                most = max(most, voices.living)
                let minutes = Int((clock.now - began) / .seconds(60))
                if minutes > minute {
                    minute = minutes
                    tell(minute, turns: turns, reached: reached.count)
                }
                guard player.track?.id == track.id else { break }
                if player.isBroken { fail("a track could not be played") }
                if !player.isPlaying, !player.isBroken {
                    try await hasPausedByItself()
                    // What was measured in that moment was no longer of its loudspeakers.
                    forgiven += probe.measured.late - late
                    pressPlay()
                }
                if let played = playedAt, let stretch = probe.stretch, stretch.from > played {
                    longestStart = max(longestStart, stretch.from - played)
                    playedAt = nil
                }
                late = probe.measured.late
                if player.place != lastPlace.place {
                    lastPlace = (clock.now, player.place)
                } else if clock.now - lastPlace.at > .seconds(5) {
                    fail("track \(turns) stands still at \(Int(player.place)) s")
                    lastPlace.at = clock.now
                }

                let second = (clock.now - turn) / .seconds(1)
                if second > 3, fault == "pause" {
                    fault = ""
                    player.pause()  // and no `pressPause`
                } else if second > 3, fault == "gap" {
                    fault = ""
                    engine.stop()
                    try await Task.sleep(for: .seconds(2))
                    NotificationCenter.default.post(
                        name: .AVAudioEngineConfigurationChange, object: engine)
                }
                if let pause = plan.pause, second >= pause {
                    plan = Plan(pause: nil, next: plan.next)
                    let paused = clock.now
                    pressPause()
                    try await Task.sleep(for: .seconds(5))
                    if engine.isRunning { fail("the loudspeakers do not rest during a pause") }
                    pressPlay()
                    turn += clock.now - paused
                } else if let next = plan.next, second >= next {
                    player.next()
                } else if second > track.length + 5 {
                    fail("the track after track \(turns) did not begin")
                    player.next()
                }
            }
        }
        pressPause()
        try await Task.sleep(for: .seconds(1))
        endStretch()
        if minute < Int(options.minutes) {
            tell(Int(options.minutes), turns: turns, reached: reached.count)
        }

        judge(output)
        if player.isPlaying || engine.isRunning { fail("it does not pause at the end") }
        // The current one, the next one, and those that leave: more only after quicker presses.
        if most > 4 { fail("up to \(most) tracks were in the memory at once") }
        if !memory.isSteady { fail("the memory grew by \(memory.growth.formatted(Self.one)) MB") }
        say(
            "memory: \(memory.growth.formatted(Self.one)) MB more in the last third than in the first,"
                + " of at most \(Memory.most.formatted()); up to \(most) tracks in it at once")
    }

    private func judge(_ output: Output) {
        let measured = probe.measured
        if output.missed > 0 { fail("\(output.missed) frames were not read in time") }
        if output.unfilled > 0 { fail("a hole of \(output.unfilled) frames") }
        if measured.late > forgiven {
            fail(
                "\(measured.overlong) renders took too long, \(measured.skipped) times the"
                    + " loudspeakers did not wait, and macOS told \(measured.overloads) overloads")
        }
        // All that the loudspeakers asked for was made of samples of the tracks, also at volume 0: but
        // for the ends of the pauses, during which nothing comes any more.
        let sounded = Double(output.sounded) / 48_000
        say(
            "\(measured.asked.formatted(Self.one)) s of sound were asked for in \(measured.renders)"
                + " renders, and \(sounded.formatted(Self.one)) s made; the slowest render took"
                + " \((measured.longest * 100).formatted(Self.one))% of its time, all of them"
                + " \((measured.share * 100).formatted(Self.one))%")
        if abs(measured.asked - sounded) > 0.02 * measured.asked {
            fail("it did not make all the sound that was asked for")
        }
        // To the hundredth: what is missing is little beside an hour.
        let missing = wall.missing.formatted(.number.precision(.fractionLength(2)))
        say(
            "by the clock on the wall it was to play for \(wall.lasted.formatted(Self.one)) s without"
                + " the pauses, and \(missing) s of sound were not asked for; the slowest start"
                + " took \(longestStart.formatted(Self.one)) s")
        if !wall.isWhole { fail("\(missing) s of sound are missing by the clock on the wall") }
    }

    private func tell(_ minute: Int, turns: Int, reached: Int) {
        guard let output else { return }
        let measured = probe.measured
        var load = [0.0]
        getloadavg(&load, 1)
        say(
            "minute \(minute): \(turns) turns of \(reached) tracks; missed \(output.missed),"
                + " holes \(output.unfilled), too long \(measured.overlong),"
                + " skipped \(measured.skipped), overloads \(measured.overloads); slowest render"
                + " \((measured.longest * 100).formatted(Self.one))%;"
                + " \(voices.living) tracks in memory, \(Memory.now.formatted(Self.one)) MB;"
                + " load \(load[0].formatted(Self.one))")
    }

    /// After the player is gone no track may be left.
    private func letGo() async {
        (output, player, engine) = (nil, nil, nil)
        let end = clock.now + .seconds(10)
        while voices.living > 0, clock.now < end { try? await Task.sleep(for: .milliseconds(100)) }
        if voices.living > 0 { fail("\(voices.living) tracks were left in the memory") }
    }

    private static let one = FloatingPointFormatStyle<Double>.number.precision(.fractionLength(1))
}
