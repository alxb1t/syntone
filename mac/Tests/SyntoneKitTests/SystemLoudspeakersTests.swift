import AVFoundation
import CoreAudio
import Synchronization
import Testing

@testable import SyntoneKit

/// The loudspeakers of the Mac itself, which each device of a test plays on.
private enum OfTheMac {
    static let name = "BuiltInSpeakerDevice"

    /// Whether this Mac has a device that is called so. macOS makes a device of a test also on one that is
    /// not there, but then it has no way out, and nothing is ever played.
    static func isThere(_ name: String = name) -> Bool {
        var (name, found) = (name as CFString, AudioObjectID(kAudioObjectUnknown))
        var asked = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyTranslateUIDToDevice,
            mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        let result = withUnsafePointer(to: &name) {
            AudioObjectGetPropertyData(
                AudioObjectID(kAudioObjectSystemObject), &asked,
                UInt32(MemoryLayout<CFString>.size), $0, &size, &found)
        }
        return result == noErr && found != kAudioObjectUnknown
    }
}

/// By that the suite below knows a Mac without loudspeakers of its own.
@Test func aDeviceThatNoMacHasIsNotThere() {
    #expect(!OfTheMac.isThere("io.github.alxb1t.syntone.no-such-device"))
}

/// What the real audio system does, at volume 0. It plays to devices of these tests' own, which nobody
/// else sees, and which play on the loudspeakers of the Mac. No setting of the Mac is touched, and nothing
/// is played to what the Mac has chosen for its sound, which may be the headphones of whoever sits there.
///
/// They play in real time and count what was missed, so `make check-mac` runs them after the others, alone.
/// A Mac without loudspeakers of its own leaves them out, and says so.
@MainActor
@Suite(
    .serialized,
    .enabled(
        if: OfTheMac.isThere(),
        "This Mac has no loudspeakers of its own, which the devices of these tests play on")
)
struct SystemLoudspeakersTests {
    /// The real ones, but for the choice, which is the test's and not that of the Mac's settings.
    final class Chosen: Loudspeakers {
        var chosen: Loudspeaker? { didSet { onChange() } }
        let system: SystemLoudspeakers
        /// Is asked as soon as the system tells that the sound does not go there any more.
        let whenLost = Mutex<@Sendable () -> Void>({})

        init(_ system: SystemLoudspeakers) { self.system = system }

        var onChange: () -> Void {
            get { system.onChange }
            set { system.onChange = newValue }
        }
        var onLost: @Sendable () -> Void {
            get { system.onLost }
            set {
                // The system does not hold these in turn, or neither would ever go.
                system.onLost = { [weak self] in
                    newValue()
                    self?.whenLost.withLock(\.self)()
                }
            }
        }
        func isThere(_ loudspeaker: Loudspeaker) -> Bool { system.isThere(loudspeaker) }
        func connect(to loudspeaker: Loudspeaker) throws { try system.connect(to: loudspeaker) }
    }

    /// A device that is gone when the test is over, or before.
    final class Device {
        private(set) var id = AudioObjectID(kAudioObjectUnknown)

        init() throws {
            let own = OfTheMac.name
            let description: [String: Any] = [
                kAudioAggregateDeviceNameKey: "A test of syntone",
                kAudioAggregateDeviceUIDKey: "io.github.alxb1t.syntone.test-\(UUID())",
                kAudioAggregateDeviceIsPrivateKey: 1,
                kAudioAggregateDeviceMainSubDeviceKey: own,
                kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: own]],
            ]
            try #require(
                AudioHardwareCreateAggregateDevice(description as CFDictionary, &id) == noErr)
        }

        func unplug() {
            if id != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(id) }
            id = AudioObjectID(kAudioObjectUnknown)
        }

        deinit { unplug() }
    }

    let folder: MusicFolder
    let loudspeakers: Chosen
    let output: Output

    init() throws {
        folder = try MusicFolder()
        (loudspeakers, output) = Self.silentOutput()
    }

    /// At volume 0, and with no loudspeakers until a test chooses a device of its own.
    private static func silentOutput() -> (Chosen, Output) {
        let engine = AVAudioEngine()
        let loudspeakers = Chosen(SystemLoudspeakers(engine: engine))
        let output = Output(engine: engine, loudspeakers: loudspeakers, time: .system)
        output.volume = 0
        return (loudspeakers, output)
    }

    private func play() async throws -> Voice {
        let file = folder.url.appending(path: "a.flac")
        try Noise(frames: 60 * 48_000, level: 0.1).write(to: file)
        let voice = try await Voice.open(file)
        output.start(voice)
        try output.play()
        try await until { voice.played > 10_000 }
        return voice
    }

    @Test func aDeviceThatGoesAwayPausesItAndNothingIsPlayedElsewhere() async throws {
        let device = try Device()
        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(device.id)
        #expect(loudspeakers.chosen?.canGo == true)
        let voice = try await play()
        let first = Atomic(-1)
        let keep: @Sendable () -> Void = { [weak voice] in
            _ = first.compareExchange(
                expected: -1, desired: voice?.played ?? -2, ordering: .sequentiallyConsistent)
        }
        loudspeakers.whenLost.withLock { $0 = keep }
        var isTold = false
        output.onGone = { isTold = true }

        device.unplug()

        try await until { isTold }
        // Longer than the audio system takes to begin on another device.
        try await Task.sleep(for: .milliseconds(500))
        let played = first.load(ordering: .sequentiallyConsistent)
        #expect(voice.played == played)
        #expect(output.missed == 0)
    }

    /// Play was pressed, and nothing has sounded there yet.
    @Test func aDeviceThatGoesAwayBeforeTheTrackIsOpenPausesItToo() async throws {
        let (device, other) = (try Device(), try Device())
        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(device.id)
        let file = folder.url.appending(path: "a.flac")
        try Noise(frames: 60 * 48_000, level: 0.1).write(to: file)
        var isTold = false
        output.onGone = { isTold = true }
        output.press()

        device.unplug()
        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(other.id)
        let voice = try await Voice.open(file)
        output.start(voice)
        try output.sound()

        try await until { isTold }
        // Longer than the audio system takes to begin on another device.
        try await Task.sleep(for: .milliseconds(500))
        #expect(voice.played == 0)
        #expect(!output.isWanted)
    }

    @Test func anotherDeviceThatIsChosenPlaysOn() async throws {
        let (one, other) = (try Device(), try Device())
        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(one.id)
        let voice = try await play()
        var isTold = false
        output.onGone = { isTold = true }

        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(other.id)
        one.unplug()  // in the moment in which it is not known yet whether the first one is gone
        try await until { isTold }
        let place = voice.played
        try output.play()
        try await until { voice.played > place + 10_000 }

        let third = try Device()
        loudspeakers.chosen = SystemLoudspeakers.loudspeaker(third.id)
        try await until { output.loudspeaker?.id == third.id }
        let next = voice.played
        try await until { voice.played > next + 10_000 }
        #expect(output.missed == 0)
    }

    /// What macOS holds of them holds nothing else.
    @Test func whenTheyAreGoneSoIsAllThatTheyPlayed() async throws {
        let file = folder.url.appending(path: "a.flac")
        try Noise(frames: 60 * 48_000, level: 0.1).write(to: file)
        weak var gone: Voice?
        do {
            let device = try Device()
            let (loudspeakers, output) = Self.silentOutput()
            loudspeakers.chosen = SystemLoudspeakers.loudspeaker(device.id)
            let voice = try await Voice.open(file)
            gone = voice
            output.start(voice)
            try output.play()
            try await until { voice.played > 1_000 }
            #expect(output.loudspeaker?.id == device.id)
        }
        try await until { gone == nil }
    }

    @Test func theMacTellsOfTheOneInItsSettings() throws {
        let system = SystemLoudspeakers(engine: AVAudioEngine())
        let chosen = try #require(system.chosen)
        #expect(system.isThere(chosen))
        #expect(system.chosen == chosen)
    }
}
