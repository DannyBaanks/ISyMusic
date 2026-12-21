import SwiftUI
import UniformTypeIdentifiers

struct RootView: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    @State private var tab: AppTab = .home
    @State private var showPlayer = false
    @State private var showImporter = false

    var body: some View {
        TabView(selection: $tab) {
            HomeView(showImporter: $showImporter, showPlayer: $showPlayer)
                .modifier(MiniPlayerInset(showPlayer: $showPlayer))
                .tabItem { Label("Inicio", systemImage: "house") }
                .tag(AppTab.home)
            LibraryView(showImporter: $showImporter)
                .modifier(MiniPlayerInset(showPlayer: $showPlayer))
                .tabItem { Label("Biblioteca", systemImage: "music.note.list") }
                .tag(AppTab.library)
            SearchView()
                .modifier(MiniPlayerInset(showPlayer: $showPlayer))
                .tabItem { Label("Buscar", systemImage: "magnifyingglass") }
                .tag(AppTab.search)
            SettingsView(showImporter: $showImporter)
                .modifier(MiniPlayerInset(showPlayer: $showPlayer))
                .tabItem { Label("Ajustes", systemImage: "gearshape") }
                .tag(AppTab.settings)
        }
        .sheet(isPresented: $showPlayer) {
            PlayerView()
                .environmentObject(library)
                .environmentObject(player)
                .presentationDragIndicator(.visible)
        }
        .fileImporter(isPresented: $showImporter, allowedContentTypes: [.audio, .folder], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { library.importItems(urls) }
        }
        .overlay(alignment: .top) {
            if library.isImporting {
                HStack(spacing: 10) {
                    ProgressView()
                    Text(library.importProgress).font(.subheadline.weight(.medium))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.regularMaterial, in: Capsule())
                .padding(.top, 4)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: library.isImporting)
        .alert(
            "Importación",
            isPresented: Binding(get: { library.importMessage != nil }, set: { if !$0 { library.importMessage = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(library.importMessage ?? "")
        }
        .alert(
            "No se pudo reproducir",
            isPresented: Binding(get: { player.errorMessage != nil }, set: { if !$0 { player.errorMessage = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(player.errorMessage ?? "")
        }
    }
}

enum AppTab: Hashable { case home, library, search, settings }
