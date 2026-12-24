// swift-tools-version: 6.0
import PackageDescription

// Lo que se puede probar sin un iPhone: cola, permisos de red, direcciones de proveedores y ecualizador.
//   swift test --package-path native/Core     (Linux o macOS)
let package = Package(
    name: "ISyMusicCore",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "ISyMusicCore", targets: ["ISyMusicCore"])],
    targets: [
        .target(name: "ISyMusicCore", swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "ISyMusicCoreTests", dependencies: ["ISyMusicCore"], swiftSettings: [.swiftLanguageMode(.v5)]),
    ]
)
