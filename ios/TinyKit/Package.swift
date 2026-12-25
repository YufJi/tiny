// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "TinyKit",
  platforms: [
    .iOS(.v16),
    .macCatalyst(.v16),
  ],
  products: [
    .library(name: "TinyKit", targets: ["TinyKit"]),
  ],
  targets: [
    .binaryTarget(
      name: "TinyHostCoreFFI",
      path: "Vendor/TinyHostCoreFFI.xcframework"
    ),
    .binaryTarget(
      name: "Flutter",
      path: "Vendor/Flutter.xcframework"
    ),
    .target(
      name: "tiny_host_core_ffiFFI",
      path: "Sources/tiny_host_core_ffiFFI",
      publicHeadersPath: "include"
    ),
    .target(
      name: "TinyKit",
      dependencies: ["tiny_host_core_ffiFFI", "TinyHostCoreFFI", "Flutter"],
      path: "Sources/TinyKit",
      resources: [
        .copy("Resources/Runtime"),
      ]
    ),
    .testTarget(
      name: "TinyKitTests",
      dependencies: ["TinyKit"],
      path: "Tests/TinyKitTests"
    ),
  ]
)
