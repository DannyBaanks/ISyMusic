import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    @Binding var showImporter: Bool
    @Binding var showPlayer: Bool

    var body: some View {
        NavigationStack {
            Group {
                if library.tracks.isEmpty {
                    EmptyLibraryView(showImporter: $showImporter)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            nowPlayingCard
                            quickButtons
                            if !library.recentTracks.isEmpty {
                                shelf("Escuchado hace poco", tracks: library.recentTracks)
                            }
                            shelf("Agregado hace poco", tracks: library.newestTracks)
                        }
                        .padding(.horizontal, 16)
                        .padding(.bottom, 24)
                    }
                }
            }
            .background(Theme.background)
            .navigationTitle("Inicio")
        }
    }

    @ViewBuilder
    private var nowPlayingCard: some View {
        if let track = player.current {
            Button { showPlayer = true } label: {
                HStack(spacing: 16) {
                    ArtworkView(track: track, size: 96, cornerRadius: 10)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("SONANDO AHORA")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.secondaryText)
                        Text(track.title).font(.headline).foregroundStyle(Theme.text).lineLimit(2)
                        Text(track.displayArtist).font(.subheadline).foregroundStyle(Theme.secondaryText).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .padding(16)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityHint("Abre el reproductor")
        }
    }

    private var quickButtons: some View {
        HStack(spacing: 12) {
            Button { player.playShuffled(library.tracks) } label: {
                Label("Aleatorio", systemImage: "shuffle").frame(maxWidth: .infinity)
            }
            Button {
                if player.shuffle { player.toggleShuffle() }
                player.play(library.favoriteTracks)
            } label: {
                Label("Favoritos", systemImage: "heart").frame(maxWidth: .infinity)
            }
            .disabled(library.favoriteTracks.isEmpty)
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .font(.body.weight(.semibold))
    }

    private func shelf(_ title: String, tracks: [Track]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title3.bold())
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(Array(tracks.enumerated()), id: \.element.id) { i, track in
                        Button { player.play(tracks, startAt: i) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                ArtworkView(track: track, size: 132, cornerRadius: 10)
                                Text(track.title).font(.subheadline.weight(.medium)).foregroundStyle(Theme.text).lineLimit(1)
                                Text(track.displayArtist).font(.caption).foregroundStyle(Theme.secondaryText).lineLimit(1)
                            }
                            .frame(width: 132)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }
}
