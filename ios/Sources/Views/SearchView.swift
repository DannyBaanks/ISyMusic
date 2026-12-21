import SwiftUI

struct SearchView: View {
    @EnvironmentObject private var library: Library
    @State private var query = ""

    var body: some View {
        NavigationStack {
            Group {
                if query.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: "magnifyingglass").font(.system(size: 40)).foregroundStyle(Theme.secondaryText)
                        Text("Busca por canción, artista o álbum.").foregroundStyle(Theme.secondaryText)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    let results = library.search(query)
                    if results.isEmpty {
                        Text("Nada coincide con «\(query)».")
                            .foregroundStyle(Theme.secondaryText)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        TrackList(tracks: results)
                    }
                }
            }
            .background(Theme.background)
            .navigationTitle("Buscar")
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Canciones, artistas, álbumes")
        }
    }
}
