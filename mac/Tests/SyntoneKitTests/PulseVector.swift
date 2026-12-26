import Foundation
import Testing

/// `docs/pulse.test-vector.json`: the numbers that both apps are tested with.
struct PulseVector: Decodable {
    struct Case: Decodable, CustomTestStringConvertible {
        struct Point: Decodable {
            let time: Double
            /// In each strength, by its name.
            let gain: [String: Double]
        }
        let name: String
        let beats: [Double]
        /// Between each beat and the next one.
        let pulses: [Int]
        let points: [Point]
        var testDescription: String { name }
    }

    struct Change: Decodable, CustomTestStringConvertible {
        struct Point: Decodable {
            let after: Double
            let depth: Double
        }
        let from: String
        let to: String
        let points: [Point]
        var testDescription: String { "from \(from) to \(to)" }
    }

    let strengths: [String: Double]
    let cases: [Case]
    let changes: [Change]

    static let page = try! JSONDecoder().decode(
        Self.self,
        from: Data(
            contentsOf: URL(filePath: #filePath)
                .appending(path: "../../../../docs/pulse.test-vector.json").standardized))
}
