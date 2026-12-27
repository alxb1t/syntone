import Foundation
import Testing

@testable import cost

/// When `make mac-cost` fails: what the app may take of one core of the processor, and what was not measured.
@MainActor @Suite struct CostTests {
    private let folder = try! MusicFolder()

    /// So many pieces, of which each took so much, or could not be measured.
    private func pieces(
        closed: [Double?] = [2.9, 3, 3.1, 3], seen: [Double?] = [3.1, 3.2, 3.3, 3.2],
        covered: [Double?] = [nil, nil, nil, nil], paused: [Double?] = [0.1, 0.2, 0.2, 0.1]
    ) -> [Scene: [Double?]] {
        [.closed: closed, .seen: seen, .covered: covered, .paused: paused]
    }

    @Test func whatItTookWhenItWasMeasuredFirstIsNoFault() {
        #expect(Limit.faults(in: pieces()) == [])
    }

    @Test func playingItMayTake5PercentInEachStateOfItsWindow() {
        let much = [5.0, 5.2, 5, 5.2]
        #expect(Limit.faults(in: pieces(closed: [5, 5, 5, 5], seen: [5, 5, 5, 5])) == [])
        #expect(
            Limit.faults(in: pieces(closed: much, seen: much, covered: much)) == [
                "playing, window closed: 5.10 %, and at most 5 %",
                "playing, window seen: 5.10 %, and at most 5 %",
                "playing, window covered: 5.10 %, and at most 5 %",
            ])
    }

    @Test func pausedItMayTakeHalfAPercent() {
        #expect(Limit.faults(in: pieces(paused: [0.5, 0.5])) == [])
        #expect(
            Limit.faults(in: pieces(paused: [0.6, 0.6])) == [
                "paused, window seen: 0.60 %, and at most 0.5 %"
            ])
    }

    @Test func theWindowMayAddHalfAPercent() {
        #expect(Limit.faults(in: pieces(closed: [3, 3], seen: [3.5, 3.5])) == [])
        #expect(
            Limit.faults(in: pieces(closed: [3, 3], seen: [3.6, 3.6])) == [
                "the window seen: 0.60 % more than closed, and at most 0.5 %"
            ])
    }

    /// It counts what a piece took that was unlike the others, for the Mac had to do that too.
    @Test func aPieceUnlikeTheOthersCounts() {
        let closed = [3, 3, 3, 3, 3, 3, 21.0]
        #expect(Limit.faults(in: pieces(closed: closed)).count == 1)
    }

    /// Over the whole time it would still be within the limit.
    @Test func whatGrowsWithTheTimeIsAFaultByTheLastQuarter() {
        let grows = [3, 3, 3, 3, 3, 3, 6, 6.0]
        #expect(
            Limit.faults(in: pieces(closed: grows, seen: grows)) == [
                "playing, window closed: 6.00 % in the last quarter, and at most 5 %",
                "playing, window seen: 6.00 % in the last quarter, and at most 5 %",
            ])
    }

    /// Each of them is within its own limit, and over the whole time so is what the window adds.
    @Test func aWindowThatGrowsDearerWithTheTimeIsAFaultByTheLastQuarter() {
        #expect(
            Limit.faults(in: pieces(closed: [3, 3, 3, 3], seen: [3, 3, 3, 4.5])) == [
                "the window seen: 1.50 % more than closed in the last quarter, and at most 0.5 %"
            ])
        // Both alike is not the window.
        #expect(Limit.faults(in: pieces(closed: [3, 3, 3, 4.5], seen: [3, 3, 3, 4.6])) == [])
    }

    /// Only a covered window can be impossible to have.
    @Test func whatWasNotMeasuredIsNotRight() {
        #expect(
            Limit.faults(in: pieces(seen: [nil, nil, nil, nil], paused: [])) == [
                "playing, window seen: it was not measured",
                "paused, window seen: it was not measured",
            ])
    }

    /// The display slept, for instance, and the window was not seen any more.
    @Test func whatWasMeasuredOnlyNowAndThenIsNotRight() {
        let often = [3, nil, 3, 3, 3, nil, 3, 3.0]
        #expect(Limit.faults(in: pieces(closed: often, seen: often)) == [])
        let seldom = [3, nil, 3, nil, 3, nil, 3, 3.0]
        #expect(
            Limit.faults(in: pieces(closed: seldom, seen: seldom, covered: seldom)) == [
                "playing, window closed: only 5 of 8 pieces were measured",
                "playing, window seen: only 5 of 8 pieces were measured",
            ])
    }

    /// It is that of the time, and not of what happened to be measured.
    @Test func theLastQuarterIsMeasuredToo() {
        let early = [3, 3.0, 3, 3, 3, 3, 3, nil]
        #expect(
            Limit.faults(in: pieces(closed: early, covered: early)) == [
                "playing, window closed: only 1 of 2 pieces in the last quarter were measured"
            ])
        #expect(
            Limit.faults(in: pieces(covered: [3, 3, 3, 3, 3, nil, 6, nil])) == [
                "playing, window covered: 6.00 % in the last quarter, and at most 5 %"
            ])
    }

    /// Something may have paused it, or something else may lie over it.
    @Test func aPieceCountsOnlyWhenItWasAsItSays() {
        for scene in Scene.allCases {
            for (isSeen, isPlaying) in [
                (true, true), (true, false), (false, true), (false, false),
            ] {
                let isSo =
                    switch scene {
                    case .closed, .covered: !isSeen && isPlaying
                    case .seen: isSeen && isPlaying
                    case .paused: isSeen && !isPlaying
                    }
                #expect(scene.isSo(isSeen: isSeen, isPlaying: isPlaying) == isSo)
            }
        }
    }

    /// It is asked at both ends and in between, too.
    @Test func aPieceDoesNotCountWhenItWasNotSoInTheMiddle() async throws {
        var looks = 0
        let isSo = { (missing: Int?) in
            looks += 1
            return looks != missing
        }
        #expect(try await Load.measure(for: 0.1, while: { isSo(nil) }) != nil)
        let all = looks
        #expect(all > 5)
        for missing in [1, all / 2, all] {
            looks = 0
            #expect(try await Load.measure(for: 0.1, while: { isSo(missing) }) == nil)
            #expect(looks == all)  // it takes its time all the same
        }
    }

    /// While it sleeps nothing is taken, and the piece would seem cheap.
    @Test func aPieceInWhichTheMacSleptDoesNotCount() async throws {
        var slept = [100.0, 105]
        let load = try await Load.measure(
            for: 0.1, while: { true }, asleep: { slept.removeFirst() })
        #expect(load == nil)
    }

    /// The script itself, with stand-ins for all that it builds: no window opens. The one for `cost` tells
    /// what macOS says that keeps the display awake for it.
    @Test func theDisplayStaysAwakeWhileItMeasures() async throws {
        let (files, tree) = (FileManager.default, folder.url)
        for name in ["mac/.build", "sample", "bin"] {
            try files.createDirectory(
                at: tree.appending(path: name), withIntermediateDirectories: true)
        }
        for name in ["mac/cost.sh", "sample/library.sql"] {
            try files.copyItem(
                at: MusicFolder.repository.appending(path: name), to: tree.appending(path: name))
        }
        // `caffeinate` asks macOS from a process under that of its program, which begins already.
        let tell = """
            tries=100
            until pmset -g assertions | grep "pid $(pgrep -x -P $$ caffeinate)(caffeinate).*Display" ||
                [ $tries = 0 ]
            do
                tries=$((tries - 1))
                sleep 0.1
            done
            echo "for $2 minutes"
            exit 1
            """
        let programs = [
            "swift": "case \"$*\" in *--show-bin-path*) echo '\(tree.path)/bin' ;; esac",
            "hour": "", "cost": tell,
        ]
        for (name, what) in programs {
            let program = tree.appending(path: "bin/\(name)")
            try "#!/bin/sh\n\(what)\n".write(to: program, atomically: true, encoding: .utf8)
            try files.setAttributes([.posixPermissions: 0o755], ofItemAtPath: program.path)
        }

        let process = Process()
        process.executableURL = URL(filePath: "/bin/sh")
        process.arguments = [tree.appending(path: "mac/cost.sh").path]
        process.environment = [
            "PATH": "\(tree.path)/bin:/usr/bin:/bin", "MINUTES": "7", "TMPDIR": tree.path,
        ]
        let said = Said(by: process)
        try process.run()
        try await until { said.now.isOver && !process.isRunning }
        #expect(said.now.text.contains("PreventUserIdleDisplaySleep"), "\(said.now.text)")
        #expect(said.now.text.contains("for 7 minutes"))
        #expect(process.terminationStatus == 1)  // that of `cost`
    }
}
