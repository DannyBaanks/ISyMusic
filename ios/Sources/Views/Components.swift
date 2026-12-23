import SwiftUI

/// Portada de la canción, o una generada estable por álbum si el archivo no trae.
struct ArtworkView: View {
    @EnvironmentObject private var library: Library
    let track: Track?
    var size: CGFloat?
    var cornerRadius: CGFloat = 8

    var body: some View {
        Color.clear
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let track, let image = library.artwork(for: track) {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    GeneratedCover(seed: track.map { $0.album.isEmpty ? $0.title : $0.album } ?? "ISyMusic")
                }
            }
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.07), lineWidth: 0.5)
            )
            .accessibilityHidden(true)
    }
}

struct GeneratedCover: View {
    let seed: String

    var body: some View {
        let hue = Double(Text2.stableHash(seed) % 360) / 360
        GeometryReader { geo in
            ZStack {
                LinearGradient(
                    colors: [
                        Color(hue: hue, saturation: 0.22, brightness: 0.36),
                        Color(hue: (hue + 0.07).truncatingRemainder(dividingBy: 1), saturation: 0.16, brightness: 0.15),
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                Text(String(seed.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                    .font(.system(size: geo.size.width * 0.4, weight: .bold, design: .rounded))
                    .foregroundStyle(Color.white.opacity(0.78))
            }
        }
    }
}

struct TrackRow: View {
    let track: Track
    var isCurrent = false
    var isPlaying = false

    var body: some View {
        HStack(spacing: 12) {
            ArtworkView(track: track, size: 48, cornerRadius: 6)
            VStack(alignment: .leading, spacing: 3) {
                Text(track.title)
                    .font(.body.weight(.medium))
                    .foregroundStyle(isCurrent ? Theme.accent : Theme.text)
                    .lineLimit(1)
                Text("\(track.displayArtist) · \(Text2.time(track.duration))")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            if isCurrent {
                Image(systemName: isPlaying ? "speaker.wave.2.fill" : "speaker.fill")
                    .foregroundStyle(Theme.accent)
                    .accessibilityLabel(isPlaying ? "Sonando" : "En pausa")
            }
        }
        .contentShape(Rectangle())
    }
}

/// Lista de canciones con lo que se espera en iPhone: tocar para reproducir, deslizar para
/// "Siguiente", "Quitar" o "Favorito", mantener pulsado para el menú y barra A–Z opcional.
struct TrackList<Header: View>: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    let tracks: [Track]
    var sectioned = false
    let header: Header
    @State private var pendingDelete: Track? = nil

    init(tracks: [Track], sectioned: Bool = false, @ViewBuilder header: () -> Header) {
        self.tracks = tracks
        self.sectioned = sectioned
        self.header = header()
    }

    private var sections: [LetterSection] {
        var order: [String] = []
        var groups: [String: [Track]] = [:]
        for track in tracks {
            let letter = Text2.indexLetter(track.title)
            if groups[letter] == nil { order.append(letter) }
            groups[letter, default: []].append(track)
        }
        return order.map { LetterSection(letter: $0, tracks: groups[$0] ?? []) }
    }

    var body: some View {
        ScrollViewReader { proxy in
            List {
                header
                if sectioned {
                    ForEach(sections) { section in
                        Section {
                            ForEach(section.tracks) { row($0) }
                        } header: {
                            Text(section.letter)
                        }
                    }
                } else {
                    ForEach(tracks) { row($0) }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .overlay(alignment: .trailing) {
                if sectioned && sections.count > 1 {
                    LetterIndex(letters: sections.map(\.letter)) { letter in
                        if let id = sections.first(where: { $0.letter == letter })?.tracks.first?.id {
                            proxy.scrollTo(id, anchor: .top)
                        }
                    }
                }
            }
        }
        .confirmationDialog(
            "¿Quitar «\(pendingDelete?.title ?? "")» de ISyMusic?",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            titleVisibility: .visible
        ) {
            Button("Quitar de la app", role: .destructive) {
                if let track = pendingDelete {
                    player.remove(trackID: track.id)
                    library.delete(track)
                }
                pendingDelete = nil
            }
            Button("Cancelar", role: .cancel) { pendingDelete = nil }
        } message: {
            Text("Se borra la copia guardada en la app. Tu archivo original no se toca.")
        }
    }

    @ViewBuilder
    private func row(_ track: Track) -> some View {
        let favorite = library.isFavorite(track.id)
        Button {
            if let i = tracks.firstIndex(where: { $0.id == track.id }) { player.play(tracks, startAt: i) }
        } label: {
            TrackRow(track: track, isCurrent: player.current?.id == track.id, isPlaying: player.isPlaying)
        }
        .buttonStyle(.plain)
        .listRowBackground(Color.clear)
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button { pendingDelete = track } label: { Label("Quitar", systemImage: "trash") }
                .tint(Theme.danger)
            Button { player.playNext(track) } label: { Label("Siguiente", systemImage: "text.insert") }
                .tint(Theme.accent)
        }
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            Button { library.toggleFavorite(track.id) } label: {
                Label(favorite ? "Quitar de favoritos" : "Favorito", systemImage: favorite ? "heart.slash" : "heart")
            }
            .tint(Theme.ok)
        }
        .contextMenu {
            Button { player.playNext(track) } label: { Label("Reproducir siguiente", systemImage: "text.insert") }
            Button { player.addToQueue(track) } label: { Label("Agregar a la cola", systemImage: "text.append") }
            Button { library.toggleFavorite(track.id) } label: {
                Label(favorite ? "Quitar de favoritos" : "Agregar a favoritos", systemImage: favorite ? "heart.slash" : "heart")
            }
            Divider()
            Button(role: .destructive) { pendingDelete = track } label: { Label("Quitar de la app", systemImage: "trash") }
        }
    }
}

struct LetterSection: Identifiable {
    let letter: String
    let tracks: [Track]
    var id: String { letter }
}

extension TrackList where Header == EmptyView {
    init(tracks: [Track], sectioned: Bool = false) {
        self.init(tracks: tracks, sectioned: sectioned) { EmptyView() }
    }
}

/// Barra A–Z: tocar o arrastrar salta a la letra, con un toque háptico por letra.
struct LetterIndex: View {
    let letters: [String]
    let onSelect: (String) -> Void
    @State private var last: String? = nil
    private let rowHeight: CGFloat = 16

    var body: some View {
        VStack(spacing: 0) {
            ForEach(letters, id: \.self) { letter in
                Text(letter)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(width: 20, height: rowHeight)
            }
        }
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    let i = Int(value.location.y / rowHeight)
                    guard letters.indices.contains(i) else { return }
                    let letter = letters[i]
                    if letter != last {
                        last = letter
                        onSelect(letter)
                        UISelectionFeedbackGenerator().selectionChanged()
                    }
                }
                .onEnded { _ in last = nil }
        )
        .padding(.trailing, 2)
        .accessibilityHidden(true)
    }
}

/// Dos botones grandes: Reproducir y Aleatorio.
struct PlayShuffleButtons: View {
    @EnvironmentObject private var player: Player
    let tracks: [Track]

    var body: some View {
        HStack(spacing: 12) {
            Button {
                if player.shuffle { player.toggleShuffle() }
                player.play(tracks)
            } label: {
                Label("Reproducir", systemImage: "play.fill").frame(maxWidth: .infinity)
            }
            Button { player.playShuffled(tracks) } label: {
                Label("Aleatorio", systemImage: "shuffle").frame(maxWidth: .infinity)
            }
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .font(.body.weight(.semibold))
        .disabled(tracks.isEmpty)
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
    }
}

struct EmptyLibraryView: View {
    @Binding var showImporter: Bool

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "music.note.list")
                .font(.system(size: 48))
                .foregroundStyle(Theme.accent)
            Text("Todavía no hay música")
                .font(.title3.bold())
            Text("Importa tus canciones desde Archivos. Puedes elegir una carpeta completa. Se copian dentro de la app y tus archivos originales no se tocan.")
                .multilineTextAlignment(.center)
                .foregroundStyle(Theme.secondaryText)
            Button { showImporter = true } label: {
                Label("Importar música", systemImage: "square.and.arrow.down")
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct MiniPlayer: View {
    @EnvironmentObject private var player: Player
    let open: () -> Void

    var body: some View {
        if let track = player.current {
            HStack(spacing: 12) {
                ArtworkView(track: track, size: 40, cornerRadius: 6)
                VStack(alignment: .leading, spacing: 2) {
                    Text(track.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(track.displayArtist).font(.caption).foregroundStyle(Theme.secondaryText).lineLimit(1)
                }
                Spacer(minLength: 8)
                Button { player.toggle() } label: {
                    Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                        .font(.title3)
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel(player.isPlaying ? "Pausar" : "Reproducir")
                Button { player.next() } label: {
                    Image(systemName: "forward.fill")
                        .font(.title3)
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Siguiente")
            }
            .foregroundStyle(Theme.text)
            .padding(.leading, 8)
            .padding(.trailing, 4)
            .padding(.vertical, 6)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(alignment: .bottom) {
                MiniProgress(clock: player.clock, duration: player.duration)
                    .frame(height: 2)
                    .padding(.horizontal, 14)
            }
            .contentShape(Rectangle())
            .onTapGesture(perform: open)
            .padding(.horizontal, 8)
            .padding(.bottom, 4)
            .accessibilityAddTraits(.isButton)
            .accessibilityHint("Abre el reproductor")
        }
    }
}

/// Línea de avance del mini reproductor: es lo único que cambia con el reloj.
private struct MiniProgress: View {
    @ObservedObject var clock: PlaybackClock
    let duration: Double

    var body: some View {
        GeometryReader { geo in
            Capsule()
                .fill(Theme.accent)
                .frame(width: geo.size.width * progress, height: 2)
        }
    }

    private var progress: CGFloat {
        guard duration > 0 else { return 0 }
        return CGFloat(min(1, max(0, clock.time / duration)))
    }
}

/// Pone el mini reproductor arriba de las pestañas, y las listas dejan espacio para él.
struct MiniPlayerInset: ViewModifier {
    @Binding var showPlayer: Bool

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom, spacing: 0) {
            MiniPlayer { showPlayer = true }
        }
    }
}
