import Foundation

@testable import SyntoneKit

/// One of the files of numbers in `docs/` that both apps are tested with, such as `order.test-vector.json`.
func sharedNumbers<Numbers: Decodable>(_ name: String) -> Numbers {
    let file = MusicFolder.repository.appending(path: "docs/\(name).test-vector.json")
    return try! JSONDecoder().decode(Numbers.self, from: Data(contentsOf: file))
}
