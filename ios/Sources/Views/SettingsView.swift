import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    @Binding var showImporter: Bool
    @State private var confirmDeleteAll = false

    private var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "?"
        let build = info?["CFBundleVersion"] as? String ?? "?"
        return "\(short) (\(build))"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Button { showImporter = true } label: {
                        Label("Importar música", systemImage: "square.and.arrow.down")
                    }
                    LabeledContent("Canciones", value: "\(library.tracks.count)")
                    LabeledContent("Espacio usado", value: ByteCountFormatter.string(fromByteCount: library.storageBytes, countStyle: .file))
                } header: {
                    Text("Biblioteca")
                } footer: {
                    Text("La música se guarda en Archivos → En mi iPhone → ISyMusic → Música. También puedes abrir un archivo de audio desde otra app con \"Abrir en ISyMusic\".")
                }

                Section {
                    Link(destination: URL(string: "https://dannybaanks.github.io/ISyMusic/")!) {
                        Label("Abrir la versión web", systemImage: "safari")
                    }
                    LabeledContent("Versión", value: version)
                } header: {
                    Text("Acerca de")
                } footer: {
                    Text("Esta app guarda su propia biblioteca. Lo que importaste en la versión web no aparece aquí: hay que importarlo otra vez.")
                }

                Section {
                    Button(role: .destructive) { confirmDeleteAll = true } label: {
                        Label("Borrar toda la biblioteca", systemImage: "trash")
                    }
                    .disabled(library.tracks.isEmpty)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Ajustes")
            .confirmationDialog("¿Borrar toda la biblioteca de ISyMusic?", isPresented: $confirmDeleteAll, titleVisibility: .visible) {
                Button("Borrar todo", role: .destructive) {
                    player.stop()
                    library.deleteAll()
                }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text("Se borran las copias guardadas en la app. Tus archivos originales no se tocan.")
            }
        }
    }
}
