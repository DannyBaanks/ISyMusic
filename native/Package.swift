// swift-tools-version: 6.0
import PackageDescription

// Shell nativo de ISyMusic para LiveContainer (AppLoader).
// La interfaz y la biblioteca viven en web/; aquí está lo que una página no puede:
// audio con ecualizador en segundo plano, vibración, llavero y conexión con modelos.
//
// Se compila solo con el SDK de iOS (xtool en Linux / Xcode en macOS):
//   native/scripts/build-ipa.sh
// Lo que no depende del iPhone está en Core/ y se prueba con:
//   swift test --package-path native/Core
let package = Package(
    name: "ISyMusic",
    platforms: [.iOS(.v16)],
    products: [
        // xtool exige un único producto *library* con el mismo nombre que
        // `product` en xtool.yml; el @main del target produce el ejecutable.
        .library(name: "ISyMusic", targets: ["ISyMusic"])
    ],
    dependencies: [.package(path: "Core")],
    targets: [
        .target(
            name: "ISyMusic",
            dependencies: [.product(name: "ISyMusicCore", package: "Core")],
            path: "App",
            swiftSettings: [.swiftLanguageMode(.v5)]
        )
    ]
)
