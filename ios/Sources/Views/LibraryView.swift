import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var library: Library
    @Binding var showImporter: Bool
    @State private var mode: LibraryMode = .songs
    @State private var query = ""

    var body: some View {
        NavigationStack {
            Group {
                if library.tracks.isEmpty {
                    EmptyLibraryView(showImporter: $showImporter)
                } else if !query.isEmpty {
                    TrackList(tracks: library.search(query))
                } else {
                    switch mode {
                    case .songs:
                        TrackList(tracks: library.sortedTracks, sectioned: true) {
                            modePicker
                            PlayShuffleButtons(tracks: library.sortedTracks)
                        }
                    case .artists:
                        List {
                            modePicker
                            ForEach(library.artists, id: \.self) { name in
                                NavigationLink(value: ArtistRoute(name: name)) {
                                    Label {
                                        Text(name).lineLimit(1)
                                    } icon: {
                                        ArtworkView(track: library.tracks(byArtist: name).first, size: 44, cornerRadius: 22)
                                    }
                                }
                                .listRowBackground(Color.clear)
                            }
                        }
                        .listStyle(.plain)
                    case .albums:
                        List {
                            modePicker
                            ForEach(library.albums, id: \.self) { album in
                                NavigationLink(value: album) {
                                    HStack(spacing: 12) {
                                        ArtworkView(track: library.tracks(inAlbum: album).first, size: 56, cornerRadius: 8)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(album.album).lineLimit(1)
                                            Text(album.artist).font(.subheadline).foregroundStyle(Theme.secondaryText).lineLimit(1)
                                        }
                                    }
                                }
                                .listRowBackground(Color.clear)
                            }
                        }
                        .listStyle(.plain)
                    case .favorites:
                        if library.favoriteTracks.isEmpty {
                            List {
                                modePicker
                                Text("Desliza una canción hacia la derecha o mantenla pulsada para marcarla como favorita.")
                                    .foregroundStyle(Theme.secondaryText)
                                    .listRowBackground(Color.clear)
                            }
                            .listStyle(.plain)
                        } else {
                            TrackList(tracks: library.favoriteTracks) {
                                modePicker
                                PlayShuffleButtons(tracks: library.favoriteTracks)
                            }
                        }
                    }
                }
            }
            .background(Theme.background)
            .navigationTitle("Biblioteca")
            .searchable(text: $query, prompt: "Buscar en tu música")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showImporter = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Importar música")
                }
            }
            .navigationDestination(for: ArtistRoute.self) { ArtistView(name: $0.name) }
            .navigationDestination(for: AlbumRoute.self) { AlbumView(album: $0) }
        }
    }

    private var modePicker: some View {
        Picker("Ver", selection: $mode) {
            ForEach(LibraryMode.allCases) { Text($0.title).tag($0) }
        }
        .pickerStyle(.segmented)
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
    }
}

enum LibraryMode: String, CaseIterable, Identifiable {
    case songs, artists, albums, favorites
    var id: String { rawValue }
    var title: String {
        switch self {
        case .songs: return "Canciones"
        case .artists: return "Artistas"
        case .albums: return "Álbumes"
        case .favorites: return "Favoritos"
        }
    }
}

struct ArtistView: View {
    @EnvironmentObject private var library: Library
    let name: String

    var body: some View {
        let tracks = library.tracks(byArtist: name)
        TrackList(tracks: tracks) {
            PlayShuffleButtons(tracks: tracks)
        }
        .background(Theme.background)
        .navigationTitle(name)
    }
}

struct AlbumView: View {
    @EnvironmentObject private var library: Library
    let album: AlbumRoute

    var body: some View {
        let tracks = library.tracks(inAlbum: album)
        TrackList(tracks: tracks) {
            VStack(spacing: 10) {
                ArtworkView(track: tracks.first, size: 220, cornerRadius: 14)
                    .shadow(color: .black.opacity(0.4), radius: 18, y: 10)
                Text(album.album).font(.title2.bold()).multilineTextAlignment(.center)
                Text(album.artist).foregroundStyle(Theme.accent)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
            PlayShuffleButtons(tracks: tracks)
        }
        .background(Theme.background)
        .navigationBarTitleDisplayMode(.inline)
    }
}
