import AVKit
import MediaPlayer
import SwiftUI

/// Reproductor en hoja: se baja arrastrando desde cualquier parte, como en iOS.
struct PlayerView: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    @Environment(\.dismiss) private var dismiss
    @State private var showQueue = false

    var body: some View {
        ZStack {
            background
            if let track = player.current {
                VStack(spacing: 0) {
                    Spacer(minLength: 24)
                    ArtworkView(track: track, cornerRadius: 14)
                        .shadow(color: .black.opacity(0.45), radius: 24, y: 14)
                        .scaleEffect(player.isPlaying ? 1 : 0.9)
                        .animation(.spring(response: 0.45, dampingFraction: 0.8), value: player.isPlaying)
                        .padding(.horizontal, 8)
                    Spacer(minLength: 24)
                    titleRow(track)
                    SeekBar(player: player, clock: player.clock).padding(.top, 20)
                    controls.padding(.top, 18)
                    VolumeSlider()
                        .frame(height: 34)
                        .padding(.top, 22)
                    bottomRow.padding(.top, 14)
                }
                .padding(.horizontal, 28)
                .padding(.bottom, 12)
            } else {
                Text("No suena nada").foregroundStyle(Theme.secondaryText)
            }
        }
        .foregroundStyle(Theme.text)
        .sheet(isPresented: $showQueue) {
            QueueView()
                .environmentObject(library)
                .environmentObject(player)
                .presentationDetents([.medium, .large])
        }
    }

    private var background: some View {
        ZStack {
            Theme.background
            if let track = player.current, let image = library.artwork(for: track) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .blur(radius: 70)
                    .opacity(0.55)
            } else {
                let hue = Double(Text2.stableHash(player.current?.album ?? "") % 360) / 360
                LinearGradient(
                    colors: [Color(hue: hue, saturation: 0.3, brightness: 0.3), Theme.background],
                    startPoint: .top,
                    endPoint: .bottom
                )
            }
            LinearGradient(colors: [.clear, .black.opacity(0.55)], startPoint: .center, endPoint: .bottom)
        }
        .ignoresSafeArea()
    }

    private func titleRow(_ track: Track) -> some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(track.title).font(.title2.bold()).lineLimit(1)
                Text(track.album.isEmpty ? track.displayArtist : "\(track.displayArtist) · \(track.album)")
                    .font(.body)
                    .foregroundStyle(Theme.text.opacity(0.7))
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            let favorite = library.isFavorite(track.id)
            Button { library.toggleFavorite(track.id) } label: {
                Image(systemName: favorite ? "heart.fill" : "heart")
                    .font(.title3)
                    .foregroundStyle(favorite ? Theme.ok : Theme.text)
                    .frame(width: 44, height: 44)
                    .background(Color.white.opacity(0.12), in: Circle())
            }
            .accessibilityLabel(favorite ? "Quitar de favoritos" : "Agregar a favoritos")
        }
    }

    private var controls: some View {
        HStack {
            Button { player.toggleShuffle() } label: {
                Image(systemName: "shuffle").font(.body.weight(.semibold))
                    .foregroundStyle(player.shuffle ? Theme.accent : Theme.text.opacity(0.7))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel(player.shuffle ? "Aleatorio: sí" : "Aleatorio: no")
            Spacer()
            Button { player.previous() } label: {
                Image(systemName: "backward.fill").font(.title).frame(width: 56, height: 56)
            }
            .accessibilityLabel("Anterior")
            Spacer()
            Button { player.toggle() } label: {
                Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 40))
                    .frame(width: 72, height: 72)
            }
            .accessibilityLabel(player.isPlaying ? "Pausar" : "Reproducir")
            Spacer()
            Button { player.next() } label: {
                Image(systemName: "forward.fill").font(.title).frame(width: 56, height: 56)
            }
            .accessibilityLabel("Siguiente")
            Spacer()
            Button { player.cycleRepeat() } label: {
                Image(systemName: player.repeatMode.symbol).font(.body.weight(.semibold))
                    .foregroundStyle(player.repeatMode == .off ? Theme.text.opacity(0.7) : Theme.accent)
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel(player.repeatMode.label)
        }
        .buttonStyle(.plain)
    }

    private var bottomRow: some View {
        HStack {
            Spacer()
            RoutePicker()
                .frame(width: 44, height: 44)
                .accessibilityLabel("AirPlay")
            Spacer()
            Button { showQueue = true } label: {
                Image(systemName: "list.bullet").font(.title3).frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Cola de reproducción")
            Spacer()
        }
        .foregroundStyle(Theme.text.opacity(0.75))
    }
}

/// Volumen del sistema (también responde a los botones físicos).
struct VolumeSlider: UIViewRepresentable {
    func makeUIView(context: Context) -> MPVolumeView {
        let view = MPVolumeView(frame: .zero)
        view.tintColor = .white
        return view
    }

    func updateUIView(_ uiView: MPVolumeView, context: Context) {}
}

/// Botón de AirPlay y audífonos Bluetooth.
struct RoutePicker: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let view = AVRoutePickerView()
        view.tintColor = UIColor.white.withAlphaComponent(0.75)
        view.activeTintColor = UIColor(Theme.accent)
        view.prioritizesVideoDevices = false
        return view
    }

    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {}
}

/// Barra de avance: sigue el reloj sin repintar el resto del reproductor.
private struct SeekBar: View {
    @ObservedObject var player: Player
    @ObservedObject var clock: PlaybackClock
    @State private var scrub: Double? = nil

    var body: some View {
        let time = scrub ?? clock.time
        VStack(spacing: 4) {
            Slider(
                value: Binding(get: { min(time, max(player.duration, 1)) }, set: { scrub = $0 }),
                in: 0...max(player.duration, 1),
                onEditingChanged: { editing in
                    if !editing, let target = scrub {
                        player.seek(to: target)
                        scrub = nil
                    }
                }
            )
            .tint(Theme.accent)
            .accessibilityLabel("Posición")
            .accessibilityValue(Text2.time(time))
            HStack {
                Text(Text2.time(time))
                Spacer()
                Text("-" + Text2.time(max(0, player.duration - time)))
            }
            .font(.caption.monospacedDigit())
            .foregroundStyle(Theme.text.opacity(0.65))
        }
    }
}
