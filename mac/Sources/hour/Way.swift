import CoreAudio
import Synchronization

/// Where the sound goes by the settings of the Mac. Asked of macOS here and not of the app, which is what
/// is tried.
struct Way: Equatable {
    var device: AudioObjectID
    /// The way out of the device, when it has more than one: its loudspeakers, or its jack.
    var source: UInt32?
    /// In samples a second.
    var rate: Double
    /// So many times others were chosen so far. When it is these again, the app may have stopped the engine
    /// for those between.
    var choice = 0

    /// Nil when there is none.
    static var now: Way? {
        let choice = choices.count.load(ordering: .relaxed)
        var device = AudioObjectID(kAudioObjectUnknown)
        let system = AudioObjectID(kAudioObjectSystemObject)
        guard read(system, kAudioHardwarePropertyDefaultOutputDevice, into: &device),
            device != kAudioObjectUnknown
        else { return nil }
        var (source, rate) = (UInt32(0), 0.0)
        let hasSource = read(device, kAudioDevicePropertyDataSource, of: true, into: &source)
        _ = read(device, kAudioDevicePropertyNominalSampleRate, into: &rate)
        return Way(device: device, source: hasSource ? source : nil, rate: rate, choice: choice)
    }

    /// Whether its device was not unplugged or switched off.
    var isThere: Bool {
        var isAlive = UInt32(0)
        return Self.read(device, kAudioDevicePropertyDeviceIsAlive, into: &isAlive) && isAlive == 1
    }

    /// Whether the app may pause by itself: when the sound went to `before`, and that is gone, or has
    /// another way out now, or no loudspeakers are chosen at all. When others are chosen and these are still
    /// there, it is to play on. Another rate is no reason either.
    static func isPauseRight(before: Way?, now: Way?, isThere: Bool) -> Bool {
        guard isThere, let now else { return true }
        return before?.device == now.device && before?.source != now.source
    }

    /// Counts from the first look on how often macOS tells that others are chosen.
    private final class Choices: Sendable {
        let count = Atomic(0)

        init() {
            var property = AudioObjectPropertyAddress(
                mSelector: kAudioHardwarePropertyDefaultOutputDevice,
                mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            AudioObjectAddPropertyListenerBlock(
                AudioObjectID(kAudioObjectSystemObject), &property, nil
            ) { @Sendable [self] _, _ in count.add(1, ordering: .relaxed) }
        }
    }
    private static let choices = Choices()

    private static func read<Value: BitwiseCopyable>(
        _ object: AudioObjectID, _ selector: AudioObjectPropertySelector, of output: Bool = false,
        into value: inout Value
    ) -> Bool {
        var property = AudioObjectPropertyAddress(
            mSelector: selector,
            mScope: output ? kAudioObjectPropertyScopeOutput : kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        var size = UInt32(MemoryLayout<Value>.size)
        return AudioObjectGetPropertyData(object, &property, 0, nil, &size, &value) == noErr
    }
}
