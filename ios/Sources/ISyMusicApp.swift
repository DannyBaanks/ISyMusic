import SwiftUI

@main
struct ISyMusicApp: App {
    @StateObject private var library: Library
    @StateObject private var player: Player

    init() {
        let library = Library()
        _library = StateObject(wrappedValue: library)
        _player = StateObject(wrappedValue: Player(library: library))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(library)
                .environmentObject(player)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
                // "Abrir en ISyMusic" desde Archivos, AppLoader u otra app.
                .onOpenURL { url in library.importItems([url]) }
        }
    }
}
