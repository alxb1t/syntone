// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "syntone",
    platforms: [.macOS("27.0")],
    products: [.executable(name: "syntone", targets: ["syntone"])],
    targets: [
        // All that has no looks: the library, the player, the sound.
        .target(name: "SyntoneKit"),
        .executableTarget(name: "syntone", dependencies: ["SyntoneKit"]),
        // An hour of playing while the Mac is busy: `make mac-hour`.
        .executableTarget(name: "hour", dependencies: ["SyntoneKit"]),
        .testTarget(name: "SyntoneKitTests", dependencies: ["SyntoneKit", "hour"]),
    ]
)
