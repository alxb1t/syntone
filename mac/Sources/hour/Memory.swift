import Darwin

/// The memory of this process over the time, as Activity Monitor counts it.
struct Memory {
    /// Above this the memory grows, in MB. A track takes 2 MB for its next seconds. What the third one
    /// took, which is there only during a fade, is kept for the next fade: with what is around it that
    /// makes up to 3 MB once, whenever the first fade is. More than that is of tracks that were not let
    /// go of, two or more. A single one is found by counting them.
    static let most = 4.0

    /// In MB, of moments that are as far from each other.
    private(set) var samples: [Double] = []

    /// In the first part of a run, a fifth of it and at most 5 minutes, all is used for the first time.
    static func warmUp(_ seconds: Double) -> Double { min(300, seconds / 5) }

    mutating func add(_ megabytes: Double) { samples.append(megabytes) }

    /// From the first third to the last third, the middle one of each, in MB.
    var growth: Double {
        let part = samples.count / 3
        guard part > 0 else { return 0 }
        return Self.middle(samples.suffix(part)) - Self.middle(samples.prefix(part))
    }

    var isSteady: Bool { growth <= Self.most }

    private static func middle(_ samples: ArraySlice<Double>) -> Double {
        samples.sorted()[samples.count / 2]
    }

    /// Of this process, now.
    static var now: Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(
            MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return result == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
    }
}
