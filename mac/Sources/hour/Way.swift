import CoreAudio

/// Where the sound goes by the settings of the Mac. Asked of macOS here and not of the app, which is what
/// is tried.
struct Way: Equatable {
    var device: AudioObjectID
    /// The way out of the device, when it has more than one: its loudspeakers, or its jack.
    var source: UInt32?
    /// In samples a second.
    var rate: Double

    /// Nil when there is none.
    static var now: Way? {
        var device = AudioObjectID(kAudioObjectUnknown)
        let system = AudioObjectID(kAudioObjectSystemObject)
        guard read(system, kAudioHardwarePropertyDefaultOutputDevice, into: &device),
            device != kAudioObjectUnknown
        else { return nil }
        var (source, rate) = (UInt32(0), 0.0)
        let hasSource = read(device, kAudioDevicePropertyDataSource, of: true, into: &source)
        _ = read(device, kAudioDevicePropertyNominalSampleRate, into: &rate)
        return Way(device: device, source: hasSource ? source : nil, rate: rate)
    }

    /// Whether its device was not unplugged or switched off.
    var isThere: Bool {
        var isAlive = UInt32(0)
        return Self.read(device, kAudioDevicePropertyDeviceIsAlive, into: &isAlive) && isAlive == 1
    }

    /// Whether the app may pause by itself: when the sound went to `before`, and that is gone, or not the
    /// one that is chosen any more. Another rate is no reason.
    static func isPauseRight(before: Way?, now: Way?, isThere: Bool) -> Bool {
        !isThere || before?.device != now?.device || before?.source != now?.source
    }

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
