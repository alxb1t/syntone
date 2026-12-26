import AVFoundation
import CoreAudio
import Synchronization

/// What sound can go to: the Mac's own loudspeakers, headphones, a screen.
struct Loudspeaker: Equatable, Sendable {
    let id: AudioObjectID
    /// Where a device with more than one way out sends the sound, by Core Audio's code. On some Macs
    /// the jack for headphones is such a way of the loudspeakers' device, on others it is a device.
    var source: UInt32? = nil
    /// Whether it can be unplugged or switched off. All can, but for those in the Mac.
    let canGo: Bool
}

/// What the Mac tells of its loudspeakers. A test has some of its own, which it can unplug.
@MainActor protocol Loudspeakers: AnyObject {
    /// The one that all sound goes to, by the settings of the Mac. Nil when there is none.
    var chosen: Loudspeaker? { get }

    /// False once it was unplugged or switched off.
    func isThere(_ loudspeaker: Loudspeaker) -> Bool

    /// The engine, which has stopped, plays there from now on.
    func connect(to loudspeaker: Loudspeaker) throws

    /// Something may be another way now. It is called too often rather than too seldom.
    var onChange: () -> Void { get set }

    /// The sound does not go where it was connected to any more. It is called on any thread, and before
    /// a sample is played elsewhere.
    var onLost: @Sendable () -> Void { get set }
}

/// Those of Core Audio.
///
/// The engine is held to one device. By itself it would follow the Mac's settings, and play on out of
/// the loudspeakers when headphones are unplugged. Even so it goes to another device when its own is
/// gone, but tells it before it plays there.
@MainActor final class SystemLoudspeakers: Loudspeakers {
    /// What is told on the threads of Core Audio.
    private final class Watch: Sendable {
        let device = Atomic(AudioObjectID(kAudioObjectUnknown))
        let onLost = Mutex<@Sendable () -> Void>({})
    }

    private struct Refused: Error { let code: OSStatus }

    private struct Listener {
        let object: AudioObjectID
        let property: AudioObjectPropertyAddress
        let tell: AudioObjectPropertyListenerBlock
    }

    var onChange: () -> Void = {}
    var onLost: @Sendable () -> Void {
        get { watch.onLost.withLock(\.self) }
        set { watch.onLost.withLock { $0 = newValue } }
    }

    private let engine: AVAudioEngine
    private let watch = Watch()
    private var ofSystem: Listener?
    private var ofDevice: [Listener] = []

    private static let system = AudioObjectID(kAudioObjectSystemObject)

    init(engine: AVAudioEngine) {
        self.engine = engine
        ofSystem = listen(to: Self.system, kAudioHardwarePropertyDefaultOutputDevice)
        let watch = Unmanaged.passUnretained(watch).toOpaque()
        engine.outputNode.withAudioUnit { unit in
            guard let unit else { return }
            AudioUnitAddPropertyListener(
                unit, kAudioOutputUnitProperty_CurrentDevice, Self.hasMoved, watch)
        }
    }

    isolated deinit {
        for listener in ofDevice + [ofSystem].compactMap(\.self) { stop(listener) }
        let watch = Unmanaged.passUnretained(watch).toOpaque()
        engine.outputNode.withAudioUnit { unit in
            guard let unit else { return }
            AudioUnitRemovePropertyListenerWithUserData(
                unit, kAudioOutputUnitProperty_CurrentDevice, Self.hasMoved, watch)
        }
    }

    var chosen: Loudspeaker? {
        let device = Self.value(of: Self.system, kAudioHardwarePropertyDefaultOutputDevice)
        guard let device, device != kAudioObjectUnknown else { return nil }
        return Self.loudspeaker(device)
    }

    func isThere(_ loudspeaker: Loudspeaker) -> Bool {
        // Headphones that are plugged in where the loudspeakers' own way out was take nothing away.
        Self.value(of: loudspeaker.id, kAudioDevicePropertyDeviceIsAlive) == 1
            && (!loudspeaker.canGo || Self.source(of: loudspeaker.id) == loudspeaker.source)
    }

    func connect(to loudspeaker: Loudspeaker) throws {
        watch.device.store(loudspeaker.id, ordering: .sequentiallyConsistent)
        var device = loudspeaker.id
        let result = engine.outputNode.withAudioUnit { unit in
            guard let unit else { return kAudioHardwareBadDeviceError }
            return AudioUnitSetProperty(
                unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, 4)
        }
        guard result == noErr else { throw Refused(code: result) }
        ofDevice.forEach(stop)
        ofDevice = [
            listen(to: loudspeaker.id, kAudioDevicePropertyDeviceIsAlive),
            listen(
                to: loudspeaker.id, kAudioDevicePropertyDataSource, kAudioObjectPropertyScopeOutput,
                isLost: true),
        ].compactMap(\.self)
    }

    static func loudspeaker(_ device: AudioObjectID) -> Loudspeaker {
        let source = source(of: device)
        let isBuiltIn =
            value(of: device, kAudioDevicePropertyTransportType)
            == kAudioDeviceTransportTypeBuiltIn
        return Loudspeaker(
            id: device, source: source, canGo: !(isBuiltIn && source == code("ispk")))
    }

    private static func source(of device: AudioObjectID) -> UInt32? {
        value(of: device, kAudioDevicePropertyDataSource, kAudioObjectPropertyScopeOutput)
    }

    private static func code(_ text: String) -> UInt32 {
        text.utf8.reduce(0) { $0 << 8 | UInt32($1) }
    }

    private static let hasMoved: AudioUnitPropertyListenerProc = { watch, unit, _, _, _ in
        let watch = Unmanaged<Watch>.fromOpaque(watch).takeUnretainedValue()
        var (device, size) = (AudioObjectID(kAudioObjectUnknown), UInt32(4))
        AudioUnitGetProperty(
            unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, &size)
        if device == watch.device.load(ordering: .sequentiallyConsistent) { return }
        watch.onLost.withLock(\.self)()
    }

    /// Nil when it has no such property, or is not there.
    private static func value(
        of object: AudioObjectID, _ selector: AudioObjectPropertySelector,
        _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal
    ) -> UInt32? {
        var property = property(selector, scope)
        var (value, size) = (UInt32(0), UInt32(4))
        let result = AudioObjectGetPropertyData(object, &property, 0, nil, &size, &value)
        return result == noErr ? value : nil
    }

    private static func property(
        _ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope
    ) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(
            mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    }

    /// Nil when it has no such property. With `isLost` the sound stops at once.
    private func listen(
        to object: AudioObjectID, _ selector: AudioObjectPropertySelector,
        _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal, isLost: Bool = false
    ) -> Listener? {
        var property = Self.property(selector, scope)
        guard AudioObjectHasProperty(object, &property) else { return nil }
        let tell: AudioObjectPropertyListenerBlock = { @Sendable [weak self, watch] _, _ in
            if isLost { watch.onLost.withLock(\.self)() }
            Task { @MainActor in self?.onChange() }
        }
        // Nil is a thread of Core Audio, which need not wait for the main one.
        AudioObjectAddPropertyListenerBlock(object, &property, nil, tell)
        return Listener(object: object, property: property, tell: tell)
    }

    private func stop(_ listener: Listener) {
        var property = listener.property
        AudioObjectRemovePropertyListenerBlock(
            listener.object, &property, nil, listener.tell)
    }
}
