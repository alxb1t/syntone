import Testing

@testable import SyntoneKit

/// The cases of the web app: `web/src/player/sitting.test.ts`.
@Suite struct SittingTests {
    let noon = Duration.seconds(12 * 3600)
    let minute = Duration.seconds(60)
    var sitting: Sitting { Sitting(played: .seconds(100), last: noon) }

    private func after(_ time: Duration, sound: Duration = .zero) -> Sitting {
        var sitting = sitting
        sitting.goOn(at: noon + time, after: sound)
        return sitting
    }

    @Test func whatWasPlayedIsAddedUp() {
        var sitting = sitting
        sitting.goOn(at: noon + .seconds(0.25), after: .seconds(0.25))
        #expect(sitting == Sitting(played: .seconds(100.25), last: noon + .seconds(0.25)))
        sitting.goOn(at: noon + .seconds(0.5), after: .seconds(0.25))
        #expect(sitting.played == .seconds(100.5))
    }

    @Test func itStandsWhileNothingSounds() {
        #expect(after(minute * 29) == sitting)
        // Many looks at it are no sound.
        var looked = sitting
        for minutes in [10, 20, 30] { looked.goOn(at: noon + minute * minutes) }
        #expect(looked.played == .zero)
    }

    @Test func after30MinutesWithoutASoundAnotherOneStartsAt0() {
        #expect(after(minute * 30 - .milliseconds(1)).played == .seconds(100))
        #expect(after(minute * 30).played == .zero)
        #expect(after(minute * 480, sound: .seconds(0.25)).played == .seconds(0.25))
    }

    @Test func itSaysWhenAnotherOneStarts() {
        #expect(!sitting.isOver(at: noon + minute * 30 - .milliseconds(1)))
        #expect(sitting.isOver(at: noon + minute * 30))
        // It sounded all the time.
        #expect(!sitting.isOver(at: noon + minute * 60, after: .seconds(3600)))
    }

    @Test func whenItSoundedAllTheTimeItHasGoneOn() {
        #expect(after(minute * 60, sound: .seconds(3600)).played == .seconds(3700))
    }

    @Test(
        arguments: [
            (0, "0:00:00"), (59, "0:00:59"), (5047, "1:24:07"), (36_000, "10:00:00"),
        ])
    func theClockShowsHoursMinutesAndSeconds(seconds: Int, face: String) {
        #expect(Sitting.face(of: seconds) == face)
    }
}
