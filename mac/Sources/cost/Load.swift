import Foundation

/// What this process and the window server take of one core of the processor and of the GPU, in %. No
/// permission is needed to ask for it.
struct Load {
    let app, appGPU, server, serverGPU: Double

    /// From now on.
    static func measure(for seconds: Double) async throws -> Load {
        let (gpu, server) = (gpuTimes, processorTime(of: windowServer))
        // What the questions take of this process is not counted.
        let (app, start) = (processorTime, Date.now)
        try await Task.sleep(for: .seconds(seconds))
        let (appThen, end) = (processorTime, Date.now)
        let (gpuThen, serverThen) = (gpuTimes, processorTime(of: windowServer))
        let share = { (before: Double, after: Double) in
            (after - before) / end.timeIntervalSince(start) * 100
        }
        let gpuShare = { (process: String) in share(gpu[process] ?? 0, gpuThen[process] ?? 0) }
        return Load(
            app: share(app, appThen), appGPU: gpuShare("\(getpid())"),
            server: share(server, serverThen), serverGPU: gpuShare(windowServer))
    }

    /// Of this one.
    private static var processorTime: Double {
        var usage = rusage()
        getrusage(RUSAGE_SELF, &usage)
        return [usage.ru_utime, usage.ru_stime].reduce(0) {
            $0 + Double($1.tv_sec) + Double($1.tv_usec) / 1e6
        }
    }

    /// Its number, as text.
    private static let windowServer = said(by: "/usr/bin/pgrep", "-x", "WindowServer")
        .trimmingCharacters(in: .whitespacesAndNewlines)

    /// `ps` says it as `626:07.62`.
    private static func processorTime(of process: String) -> Double {
        said(by: "/bin/ps", "-o", "time=", "-p", process)
            .trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ":")
            .reduce(0) { $0 * 60 + (Double($1) ?? 0) }
    }

    /// By the numbers of the processes, as the driver of the GPU counts them.
    private static var gpuTimes: [String: Double] {
        var times: [String: Double] = [:]
        var sum = 0.0
        // Of each program that uses it there are its times first, and then whose they are.
        for line in said(
            by: "/usr/sbin/ioreg", "-r", "-c", "AGXDeviceUserClient", "-l", "-w0"
        ).split(separator: "\n") {
            if line.contains("\"AppUsage\"") {
                sum = line.matches(of: /accumulatedGPUTime"=(\d+)/)
                    .reduce(0) { $0 + (Double($1.1) ?? 0) / 1e9 }
            } else if let match = line.firstMatch(of: /IOUserClientCreator" = "pid (\d+),/) {
                times[String(match.1), default: 0] += sum
                sum = 0
            }
        }
        return times
    }

    private static func said(by program: String, _ arguments: String...) -> String {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(filePath: program)
        process.arguments = arguments
        process.standardOutput = output
        try? process.run()
        let said = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return String(decoding: said, as: UTF8.self)
    }
}
