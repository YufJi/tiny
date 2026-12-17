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
    .target(
      name: "tiny_host_core_ffiFFI",
      path: "Sources/tiny_host_core_ffiFFI",
      publicHeadersPath: "include"
    ),
    .target(
      name: "TinyKit",
      dependencies: ["tiny_host_core_ffiFFI"],
      path: "Sources/TinyKit",
      resources: [
        .copy("Resources/Runtime"),
      ]
    ),
  ]
)
