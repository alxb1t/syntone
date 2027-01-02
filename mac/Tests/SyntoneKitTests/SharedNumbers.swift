import Foundation

@testable import SyntoneKit

/// One of the files of numbers in `docs/` that both apps are tested with, such as `order.test-vector.json`.
func sharedNumbers<Numbers: Decodable>(_ name: String, as type: Numbers.Type = Numbers.self)
    -> Numbers
{
    let file = MusicFolder.repository.appending(path: "docs/\(name).test-vector.json")
    return try! JSONDecoder().decode(type, from: Data(contentsOf: file))
}
