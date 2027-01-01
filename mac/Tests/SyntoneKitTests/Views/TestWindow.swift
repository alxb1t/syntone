import AppKit
import SwiftUI
import Testing

@testable import SyntoneKit
@testable import SyntoneViews

/// The window of the app, with hands of a test on it. Its events go the way that those of macOS go, from
/// `sendEvent` on. It is open, for SwiftUI does nothing in one that is not, but nobody sees it, and it
/// takes the focus from nobody.
@MainActor final class TestWindow {
    let window: NSWindow
    /// So often the app was asked to quit, which would end all tests.
    private(set) var quits = 0
    /// What VoiceOver was told, wherever it stood.
    private(set) var said: [String] = []

    /// `time` is that of the drawn background. What macOS says of Reduce Motion and of Increase Contrast
    /// does not count, and no setting of this Mac is changed.
    init(
        for player: Player, question: TwoSteps = TwoSteps(), time: Time = .system,
        reducesMotion: Bool = false, increasesContrast: Bool = false
    ) {
        TestApplication.begin()
        var quit: () -> Void = {}
        var say: (String) -> Void = { _ in }
        let hands = Hands(
            for: player, question: question, time: time, quit: { quit() }, say: { say($0) })
        window = SeenWindow(
            for: player, hands: hands, reducesMotion: reducesMotion,
            increasesContrast: increasesContrast)
        quit = { [weak self] in self?.quits += 1 }
        say = { [weak self] in self?.said.append($0) }
        open()
    }

    private func open() {
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        TestApplication.key = window
        Beeps.counts[ObjectIdentifier(window)] = 0  // another one may have had its address
        window.orderFrontRegardless()
        // Away from the real mouse, which a control would answer to.
        window.setFrameOrigin(CGPoint(x: -5000, y: -5000))
    }

    func close() {
        window.close()
        if TestApplication.key === window { TestApplication.key = nil }
    }

    /// So often macOS would have beeped, for a key that nothing has taken.
    var beeps: Int { Beeps.counts[ObjectIdentifier(window)] ?? 0 }

    /// Whether macOS says that somebody can see it.
    var isSeen: Bool {
        get { (window as? SeenWindow)?.isSeen ?? false }
        set {
            (window as? SeenWindow)?.isSeen = newValue
            NotificationCenter.default.post(
                name: NSWindow.didChangeOcclusionStateNotification, object: window)
        }
    }

    // MARK: What is there

    /// A control, or a text, as VoiceOver has it.
    struct Part {
        fileprivate let node: NSObject

        private func ask<Value>(_ key: String, _: Value.Type = Value.self) -> Value? {
            node.value(forKey: key) as? Value
        }
        var role: String { ask("accessibilityRole") ?? "" }
        var name: String { ask("accessibilityLabel") ?? "" }
        var value: String { node.value(forKey: "accessibilityValue").map { "\($0)" } ?? "" }
        /// What it says of itself when it is asked.
        var help: String { ask("accessibilityHelp") ?? "" }
        /// VoiceOver goes where the keyboard is.
        var isFocused: Bool { ask("accessibilityFocused") ?? false }
        var isEnabled: Bool { ask("accessibilityEnabled") ?? false }
        fileprivate var frame: CGRect {
            (node.value(forKey: "accessibilityFrame") as? NSValue)?.rectValue ?? .null
        }
        fileprivate var children: [NSObject] { ask("accessibilityChildren") ?? [] }
        /// False when it is nothing that can be pressed.
        func press() -> Bool {
            perform(#selector((any NSAccessibilityProtocol).accessibilityPerformPress))
        }

        /// A step up, as VoiceOver asks for it. False when it is nothing that has steps.
        func increment() -> Bool {
            perform(#selector((any NSAccessibilityProtocol).accessibilityPerformIncrement))
        }

        /// A step down.
        func decrement() -> Bool {
            perform(#selector((any NSAccessibilityProtocol).accessibilityPerformDecrement))
        }

        private func perform(_ action: Selector) -> Bool {
            guard node.responds(to: action) else { return false }
            typealias Action = @convention(c) (NSObject, Selector) -> Bool
            return unsafeBitCast(node.method(for: action), to: Action.self)(node, action)
        }
    }

    /// From the top to the bottom, without those that only hold others.
    var parts: [Part] {
        func all(in node: NSObject) -> [Part] {
            let part = Part(node: node)
            return [part] + part.children.flatMap(all)
        }
        return window.contentView.map(all) ?? []
    }

    /// All that can be pressed or moved.
    var controls: [Part] {
        parts.filter {
            ["AXButton", "AXCheckBox", "AXSlider"].contains($0.role) && !$0.name.isEmpty
        }
    }

    var isPickerOpen: Bool { has("Selection") }

    var isListOpen: Bool { has("Tracks") }

    func has(_ name: String) -> Bool { parts.contains { $0.name == name || $0.value == name } }

    func part(_ name: String) throws -> Part {
        try #require(parts.first { $0.name == name || $0.value == name }, "\(name) is not there")
    }

    /// From the top left corner of the window.
    func place(of name: String) throws -> CGRect {
        let onScreen = try part(name).frame
        let inWindow = window.convertFromScreen(onScreen)
        return CGRect(
            x: inWindow.minX, y: window.frame.height - inWindow.maxY, width: inWindow.width,
            height: inWindow.height)
    }

    /// VoiceOver has no place for it, for it is a view of AppKit in one of SwiftUI.
    func slider() throws -> CGRect {
        let slider = try view(NSSlider.self)
        return slider.convert(slider.bounds, to: window.contentView)
    }

    /// The one of AppKit that is of this kind.
    func view<Kind: NSView>(_: Kind.Type = Kind.self) throws -> Kind {
        func find(in view: NSView) -> Kind? {
            view as? Kind ?? view.subviews.lazy.compactMap(find).first
        }
        return try #require(window.contentView.flatMap(find))
    }

    /// The one that shows that it has the focus. Nil when none does.
    func focused() throws -> String? {
        let picture = try picture()
        return try parts.map(\.name).first { name in
            let place = name == "Volume" ? try slider() : try self.place(of: name)
            let ring = 3.0
            // In the middle of its upper edge, and of its lower one.
            return !name.isEmpty
                && [place.minY - ring, place.maxY + ring].allSatisfy {
                    $0 < window.frame.height
                        && picture.colour(Int(place.midX * 2), Int($0 * 2))
                            == numbers(Tokens.Colour.accent)
                }
        }
    }

    // MARK: The hands

    /// A key: what it types without a modifier, and its code.
    struct Key {
        let types: String
        let code: UInt16

        static let space = Key(types: " ", code: 49)
        static let tab = Key(types: "\t", code: 48)
        static let enter = Key(types: "\r", code: 36)
        static let escape = Key(types: "\u{1B}", code: 53)
        static let backTab = Key(types: "\u{19}", code: 48)
        static let up = Key(types: "\u{F700}", code: 126)
        static let down = Key(types: "\u{F701}", code: 125)
        static let left = Key(types: "\u{F702}", code: 123)
        static let right = Key(types: "\u{F703}", code: 124)
        static let like = Key(types: "l", code: 37)
        static let tracks = Key(types: "t", code: 17)
        /// `1` to `4`.
        static let steps = zip(["1", "2", "3", "4"], [18, 19, 20, 21] as [UInt16]).map(Key.init)
    }

    /// Held down it types again and again, by itself.
    func press(
        _ key: Key, _ modifiers: NSEvent.ModifierFlags = [], times: Int = 1, isHeld: Bool = false
    ) async {
        for _ in 0..<times {
            send(.keyDown, key, modifiers)
            if isHeld { for _ in 0..<3 { send(.keyDown, key, modifiers, isRepeat: true) } }
            send(.keyUp, key, modifiers)
            await rest()
        }
    }

    private func send(
        _ type: NSEvent.EventType, _ key: Key, _ modifiers: NSEvent.ModifierFlags,
        isRepeat: Bool = false
    ) {
        let event = NSEvent.keyEvent(
            with: type, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, characters: key.types, charactersIgnoringModifiers: key.types,
            isARepeat: isRepeat, keyCode: key.code)
        TestApplication.key = window
        window.sendEvent(event!)
    }

    func click(_ name: String, times: Int = 1) async throws {
        let place = try place(of: name)
        await click(at: CGPoint(x: place.midX, y: place.midY), times: times)
    }

    func click(at place: CGPoint, times: Int = 1) async {
        for time in 1...times {
            send(.leftMouseDown, at: place, clicks: time)
            send(.leftMouseUp, at: place, clicks: time)
            await rest()  // the window has long answered when a hand clicks again
        }
    }

    /// Where the real mouse is. It is only asked, never moved: it is in the hand of whoever sits at this Mac.
    var mouse: () -> CGPoint = { NSEvent.mouseLocation }

    /// It stays there. SwiftUI believes it only when the real mouse was in the window as its view came, so
    /// the window goes there, and its view comes again.
    func move(to name: String) async throws {
        try await move { try self.place(of: name) }
    }

    func move(to place: CGPoint) async throws {
        try await move { CGRect(origin: place, size: .zero) }
    }

    private func move(to place: () throws -> CGRect) async throws {
        let content = try #require(window.contentView)
        // The real mouse is in the middle of the window, as far from its edges as it can be. When it has
        // left meanwhile all the same, the window follows it and the view comes once more.
        var tries = 0
        repeat {
            try #require(tries < 20, "the real mouse does not stay where it is")
            tries += 1
            let (real, size) = (mouse(), window.frame.size)
            window.setFrameOrigin(
                CGPoint(x: real.x - size.width / 2, y: real.y - size.height / 2))
            window.contentView = nil
            window.contentView = content
            await rest()
        } while !window.frame.contains(mouse())
        let place = try place()
        let event = event(.mouseMoved, at: CGPoint(x: place.midX, y: place.midY))
        content.mouseMoved(with: event)
        await rest()
    }

    func send(_ type: NSEvent.EventType, at place: CGPoint, clicks: Int = 1) {
        TestApplication.key = window
        window.sendEvent(event(type, at: place, clicks: clicks))
    }

    private func event(
        _ type: NSEvent.EventType, at place: CGPoint, clicks: Int = 0
    ) -> NSEvent {
        NSEvent.mouseEvent(
            with: type, location: CGPoint(x: place.x, y: window.frame.height - place.y),
            modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: clicks,
            pressure: 1)!
    }

    /// SwiftUI draws what has changed at the end of a turn of the run loop.
    func rest() async {
        for _ in 0..<3 {
            await withCheckedContinuation { done in
                RunLoop.main.perform(inModes: [.common]) { done.resume() }
            }
        }
    }

    // MARK: Its picture

    /// The colour of a point, red, green and blue from 0 to 255.
    func colour(_ x: Double, _ y: Double) throws -> [Int] {
        try picture().colour(Int(x * 2), Int(y * 2))
    }

    /// The brightest one in this part of the window: that of the text there, where its strokes are full.
    func brightest(in place: CGRect) throws -> [Int] {
        let picture = try picture()
        var brightest = [0, 0, 0]
        for y in Int(place.minY * 2)..<Int(place.maxY * 2) {
            for x in Int(place.minX * 2)..<Int(place.maxX * 2) {
                let colour = picture.colour(x, y)
                if colour.reduce(0, +) > brightest.reduce(0, +) { brightest = colour }
            }
        }
        return brightest
    }

    /// How wide the control is that lies across this part, from edge to edge. It is brighter than the
    /// background, which begins the part.
    func edges(in place: CGRect) throws -> Double {
        let picture = try picture()
        let across = Int(place.minX * 2)..<Int(place.maxX * 2)
        let ground = picture.colour(across.lowerBound, Int(place.midY * 2)).reduce(0, +)
        let drawn = across.filter {
            picture.colour($0, Int(place.midY * 2)).reduce(0, +) > ground + 40
        }
        return Double((drawn.last ?? 0) - (drawn.first ?? 0) + 1) / 2
    }

    /// Where in this part something is drawn on `bg-0`.
    func ink(in place: CGRect) throws -> CGRect {
        let picture = try picture()
        let ground = numbers(Tokens.Colour.bg0)
        var ink = CGRect.null
        for y in Int(place.minY * 2)..<Int(place.maxY * 2) {
            for x in Int(place.minX * 2)..<Int(place.maxX * 2)
            where zip(picture.colour(x, y), ground).contains(where: { abs($0 - $1) > 60 }) {
                let point = CGRect(x: Double(x) / 2, y: Double(y) / 2, width: 0.5, height: 0.5)
                ink = ink.union(point)
            }
        }
        return ink
    }

    /// 800 × 1200 pixels.
    func picture() throws -> NSBitmapImageRep {
        let all = try #require(window.contentView?.superview)
        let picture = NSBitmapImageRep.empty(
            Int(all.bounds.width) * 2, Int(all.bounds.height) * 2)
        picture.size = all.bounds.size
        all.cacheDisplay(in: all.bounds, to: picture)
        return picture
    }
}

extension NSBitmapImageRep {
    /// Of so many pixels, in sRGB.
    static func empty(_ width: Int, _ height: Int) -> NSBitmapImageRep {
        NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!.retagging(with: .sRGB)!
    }

    fileprivate func colour(_ x: Int, _ y: Int) -> [Int] {
        var parts = [0, 0, 0, 0]
        getPixel(&parts, atX: x, y: y)
        return Array(parts[..<3])
    }
}

/// Nobody sees the window of a test, but it believes that somebody does, until the test says otherwise.
private final class SeenWindow: PlayerWindow {
    var isSeen = true

    override var occlusionState: NSWindow.OcclusionState { isSeen ? .visible : [] }

    /// It stays where nobody sees it, also when it is opened anew.
    override func constrainFrameRect(_ frame: NSRect, to screen: NSScreen?) -> NSRect { frame }
}

/// Names as long as they may come.
enum Long {
    static let name =
        "The long way home through the harbour, past the lanterns, with rain on every roof"
    static let category = "Contemporary orchestral music"
    static let mood = "Contemplative and slow"
}

/// Red, green and blue, from 0 to 255.
func numbers(_ colour: Color) -> [Int] {
    let parts = colour.resolve(in: EnvironmentValues())
    return [parts.red, parts.green, parts.blue].map { Int(($0 * 255).rounded()) }
}

/// Whoever sits at this Mac would hear the beeps of the tests. They are counted, for the whole process,
/// from the first window on.
@MainActor private enum Beeps {
    static var counts: [ObjectIdentifier: Int] = [:]

    static func silence() {
        let count = { (window: NSWindow?) in
            if let window { counts[ObjectIdentifier(window), default: 0] += 1 }
        }
        // For a key that no one takes AppKit beeps in the first, and for Esc in the second.
        let refuse: @convention(block) (NSResponder, Selector) -> Void = { responder, event in
            guard event == #selector(NSResponder.keyDown) else { return }
            count(responder as? NSWindow ?? (responder as? NSView)?.window)
        }
        let cancel: @convention(block) (NSWindow, Any?) -> Void = { window, _ in count(window) }
        replace(#selector(NSResponder.noResponder(for:)), of: NSResponder.self, by: refuse)
        replace(#selector(NSResponder.noResponder(for:)), of: NSWindow.self, by: refuse)
        replace(#selector(NSResponder.cancelOperation), of: NSWindow.self, by: cancel)
    }

    private static func replace(_ selector: Selector, of type: AnyClass, by block: Any) {
        let method = class_getInstanceMethod(type, selector)!
        method_setImplementation(method, imp_implementationWithBlock(block))
    }
}

/// For tests of the window: it plays as in a `PlayerSuite`, and what they open is closed after them.
@MainActor class WindowSuite: PlayerSuite {
    private var windows: [TestWindow] = []
    /// That of the drawn background. It is apart from that of the player, which waits for other things.
    let sceneryTime = TestTime()

    /// The 4 seconds of a question are in the hands of the test, as all other time.
    func openWindow(
        for player: Player, reducesMotion: Bool = false, increasesContrast: Bool = false
    ) async -> TestWindow {
        let question = TwoSteps(time: time.time)
        let window = TestWindow(
            for: player, question: question, time: sceneryTime.time, reducesMotion: reducesMotion,
            increasesContrast: increasesContrast)
        windows.append(window)
        await window.rest()
        return window
    }

    isolated deinit { for window in windows { window.close() } }
}

/// Says that the window of a test is the one with the keyboard, for macOS moves the focus in no other.
/// The app that really has it keeps it.
final class TestApplication: NSApplication {
    static weak var key: NSWindow?

    override var keyWindow: NSWindow? { Self.key ?? super.keyWindow }

    static func begin() {
        NSApplication.drawTextAsDesigned()
        guard !(NSApplication.shared is TestApplication) else { return }
        object_setClass(NSApplication.shared, TestApplication.self)
        NSApplication.shared.setActivationPolicy(.prohibited)
        Beeps.silence()
        // SwiftUI tells what is there only when somebody asks, as VoiceOver does by this.
        let set = NSSelectorFromString("accessibilitySetValue:forAttribute:")
        NSApplication.shared.perform(set, with: true, with: "AXEnhancedUserInterface")
    }
}

/// A test that fails prints what is in the window, and not all that the player is made of.
extension TestWindow: @preconcurrency CustomReflectable {
    var customMirror: Mirror {
        Mirror(self, children: parts.map { ($0.role, "\($0.name) \($0.value)" as Any) })
    }
}
