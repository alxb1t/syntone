import Foundation

/// Keeps the processor and the disk busy, in a process of its own, so that neither its memory nor its
/// threads are those of the app.
///
/// It ends when nobody holds the other end of its input any more: also when whoever started it was
/// killed.
enum Busy {
    static let argument = "--busy"

    /// Those of the ten or so of a Mac that are left alone, for whoever sits at it.
    private static let left = 4

    static func start(in folder: URL) throws -> Process {
        let process = Process()
        process.executableURL = Bundle.main.executableURL
        process.arguments = [argument, folder.path]
        process.standardInput = Pipe()
        try process.run()
        return process
    }

    static var cores: Int { max(1, ProcessInfo.processInfo.activeProcessorCount - left) }

    static func run(in folder: URL) -> Never {
        for _ in 0..<cores { Thread.detachNewThread(count) }
        let file = folder.appending(path: "busy")
        Thread.detachNewThread { read(file) }
        Thread.detachNewThread { write(folder.appending(path: "busy-too")) }
        _ = FileHandle.standardInput.readDataToEndOfFile()
        exit(0)
    }

    /// Over more memory than the caches of the processor hold.
    private static func count() {
        var numbers = [Double](repeating: 1, count: 1 << 22)
        while true {
            for i in 1..<numbers.count { numbers[i] = (numbers[i - 1] + numbers[i]) * 0.5 }
        }
    }

    /// Reads as fast as the disk can, past the memory of macOS, half of the time.
    private static func read(_ file: URL) {
        let size = 256 << 20
        guard FileManager.default.createFile(atPath: file.path, contents: Data(count: size)),
            let handle = try? FileHandle(forReadingFrom: file)
        else { return }
        _ = fcntl(handle.fileDescriptor, F_NOCACHE, 1)
        let clock = ContinuousClock()
        while true {
            autoreleasepool {
                let took = clock.measure {
                    try? handle.seek(toOffset: 0)
                    while let piece = try? handle.read(upToCount: 4 << 20), !piece.isEmpty {}
                }
                Thread.sleep(forTimeInterval: took / .seconds(1))
            }
        }
    }

    /// 1 MB twice a second, and waits until it is on the disk. An hour of it is 7 GB.
    private static func write(_ file: URL) {
        guard FileManager.default.createFile(atPath: file.path, contents: nil),
            let handle = try? FileHandle(forWritingTo: file)
        else { return }
        let piece = Data((0..<1 << 20).map { _ in UInt8.random(in: 0...255) })
        while true {
            try? handle.seek(toOffset: 0)
            try? handle.write(contentsOf: piece)
            _ = fcntl(handle.fileDescriptor, F_FULLFSYNC)
            Thread.sleep(forTimeInterval: 0.5)
        }
    }
}
