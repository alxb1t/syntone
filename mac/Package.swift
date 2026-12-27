// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "syntone",
    platforms: [.macOS("27.0")],
    products: [.executable(name: "syntone", targets: ["syntone"])],
    targets: [
        // All that has no looks: the library, the player, the sound.
        .target(name: "SyntoneKit"),
        // All that is seen of it. It is no part of the app's own target, so that tests can open its window.
        .target(name: "SyntoneViews", dependencies: ["SyntoneKit"]),
        .executableTarget(name: "syntone", dependencies: ["SyntoneKit", "SyntoneViews"]),
        // An hour of playing while the Mac is busy: `make mac-hour`.
        .executableTarget(name: "hour", dependencies: ["SyntoneKit"]),
        // What the app costs the Mac: `make mac-cost`.
        .executableTarget(name: "cost", dependencies: ["SyntoneKit", "SyntoneViews"]),
        // The app as a test can start it, where nobody sees it: `AppTests`.
        .executableTarget(
            name: "trial", dependencies: ["SyntoneKit", "SyntoneViews"], path: "Tests/trial"),
        // Of both, for the tests of a window play too.
        .testTarget(
            name: "SyntoneKitTests",
            dependencies: ["SyntoneKit", "SyntoneViews", "hour", "cost", "trial"]),
    ]
)
