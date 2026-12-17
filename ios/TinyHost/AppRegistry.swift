import Foundation
import TinyKit

struct AppRegistryFile: Decodable {
  let apps: [AppInfo]
}

enum AppRegistryError: LocalizedError {
  case missingBundle
  case missingRegistry
  case invalidRegistry(String)

  var errorDescription: String? {
    switch self {
    case .missingBundle:
      return "应用资源目录不可用"
    case .missingRegistry:
      return "缺少 Generated/apps.json，请先运行 pnpm ios:assets"
    case .invalidRegistry(let message):
      return "apps.json 解析失败：\(message)"
    }
  }
}

enum AppRegistry {
  static func load(bundle: Bundle = .main) throws -> [AppInfo] {
    guard let resourceRoot = bundle.resourceURL else {
      throw AppRegistryError.missingBundle
    }
    let url = resourceRoot.appendingPathComponent("Generated/apps.json")
    guard let data = try? Data(contentsOf: url) else {
      throw AppRegistryError.missingRegistry
    }
    do {
      return try JSONDecoder().decode(AppRegistryFile.self, from: data).apps
    } catch {
      throw AppRegistryError.invalidRegistry(error.localizedDescription)
    }
  }
}
