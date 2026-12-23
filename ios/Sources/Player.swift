import AVFoundation
import MediaPlayer
import SwiftUI
import UIKit

/// Reloj de la reproducción, aparte del reproductor: avanza dos veces por segundo y solo repinta la
/// barra de progreso, no las listas ni los ajustes.
@MainActor
final class PlaybackClock: ObservableObject {
    @Published fileprivate(set) var time: Double = 0
}

/// Reproductor nativo: audio del sistema (sigue con la pantalla bloqueada), controles del Centro de
/// control y la pantalla bloqueada, audífonos, AirPlay e interrupciones como llamadas.
@MainActor
final class Player: ObservableObject {
    @Published private(set) var queue: [Track] = []
    @Published private(set) var index = 0
    @Published private(set) var isPlaying = false
    @Published private(set) var duration: Double = 0
    @Published private(set) var shuffle = false
    @Published private(set) var repeatMode: RepeatMode = .off
    @Published var errorMessage: String?

    let clock = PlaybackClock()
    private(set) var currentTime: Double {
        get { clock.time }
        set { clock.time = newValue }
    }

    private let player = AVPlayer()
    private weak var library: Library?
    private var originalQueue: [Track] = []
    private var resumeAfterInterruption = false
    private var timeObserver: Any?
    private var observers: [NSObjectProtocol] = []

    var current: Track? { queue.indices.contains(index) ? queue[index] : nil }
    var upcoming: [Track] { index + 1 < queue.count ? Array(queue[(index + 1)...]) : [] }

    init(library: Library) {
        self.library = library
        configureSession()
        configureRemoteCommands()
        observe()
    }

    // MARK: - Reproducir

    func play(_ tracks: [Track], startAt start: Int = 0) {
        guard !tracks.isEmpty else { return }
        let first = min(max(start, 0), tracks.count - 1)
        originalQueue = tracks
        if shuffle {
            var rest = tracks
            let firstTrack = rest.remove(at: first)
            rest.shuffle()
            queue = [firstTrack] + rest
            index = 0
        } else {
            queue = tracks
            index = first
        }
        load(autoplay: true)
    }

    func playShuffled(_ tracks: [Track]) {
        guard !tracks.isEmpty else { return }
        shuffle = true
        play(tracks, startAt: Int.random(in: 0..<tracks.count))
    }

    func toggle() {
        guard current != nil else { return }
        isPlaying ? pause() : resume()
    }

    func resume() {
        guard current != nil else { return }
        if player.currentItem == nil { load(autoplay: true); return }
        try? AVAudioSession.sharedInstance().setActive(true)
        player.play()
        isPlaying = true
        updateNowPlaying()
    }

    func pause() {
        resumeAfterInterruption = false
        player.pause()
        isPlaying = false
        updateNowPlaying()
    }

    func next() { advance(manual: true) }

    func previous() {
        if currentTime > 3 || index == 0 {
            seek(to: 0)
        } else {
            index -= 1
            load(autoplay: true)
        }
    }

    func seek(to seconds: Double) {
        let target = max(0, min(seconds, duration > 0 ? duration : seconds))
        currentTime = target
        player.seek(to: CMTime(seconds: target, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        updateNowPlaying()
    }

    func toggleShuffle() {
        shuffle.toggle()
        guard let now = current else { return }
        if shuffle {
            originalQueue = queue // con lo que se quitó o reordenó antes de mezclar
            var rest = queue
            rest.remove(at: index)
            rest.shuffle()
            queue = [now] + rest
            index = 0
        } else if let i = originalQueue.firstIndex(where: { $0.id == now.id }) {
            queue = originalQueue
            index = i
        }
    }

    func cycleRepeat() { repeatMode = repeatMode.next }

    // MARK: - Cola

    func playNext(_ track: Track) {
        if queue.isEmpty { play([track]); return }
        queue.insert(track, at: index + 1)
        originalQueue.append(track)
    }

    func addToQueue(_ track: Track) {
        if queue.isEmpty { play([track]); return }
        queue.append(track)
        originalQueue.append(track)
    }

    func removeUpcoming(at offsets: IndexSet) {
        let absolute = IndexSet(offsets.map { $0 + index + 1 })
        // También sale del orden original: al apagar el aleatorio no debe volver.
        for i in absolute {
            if let at = originalQueue.lastIndex(where: { $0.id == queue[i].id }) { originalQueue.remove(at: at) }
        }
        queue.remove(atOffsets: absolute)
    }

    func moveUpcoming(from offsets: IndexSet, to destination: Int) {
        guard queue.indices.contains(index) else { return }
        var rest = upcoming
        rest.move(fromOffsets: offsets, toOffset: destination)
        queue = Array(queue[...index]) + rest
    }

    /// La canción se borró de la biblioteca: sale de la cola y, si sonaba, se detiene.
    func remove(trackID: String) {
        originalQueue.removeAll { $0.id == trackID }
        if current?.id == trackID {
            stop()
            return
        }
        if let i = queue.firstIndex(where: { $0.id == trackID }) {
            queue.remove(at: i)
            if i < index { index -= 1 }
        }
    }

    func stop() {
        player.pause()
        player.replaceCurrentItem(with: nil)
        queue = []
        originalQueue = []
        index = 0
        isPlaying = false
        currentTime = 0
        duration = 0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    // MARK: - Interno

    private func load(autoplay: Bool) {
        guard let track = current, let library else { stop(); return }
        let url = library.fileURL(for: track)
        guard FileManager.default.fileExists(atPath: url.path) else {
            errorMessage = "No encontré el archivo de «\(track.title)». Vuelve a importarlo."
            pause()
            return
        }
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        currentTime = 0
        duration = track.duration
        if autoplay {
            library.recordPlay(track.id)
            resume()
        } else {
            updateNowPlaying()
        }
    }

    private func advance(manual: Bool) {
        guard !queue.isEmpty else { return }
        if !manual && repeatMode == .one {
            seek(to: 0)
            resume()
            return
        }
        if index + 1 < queue.count {
            index += 1
            load(autoplay: true)
        } else if repeatMode != .off {
            index = 0
            load(autoplay: true)
        } else {
            pause()
            seek(to: 0)
        }
    }

    private func tick(_ time: CMTime) {
        let seconds = time.seconds
        if seconds.isFinite { currentTime = seconds }
        if let d = player.currentItem?.duration.seconds, d.isFinite, d > 0, abs(d - duration) > 0.5 {
            duration = d
            updateNowPlaying()
        }
    }

    private func configureSession() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
    }

    private func observe() {
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            Task { @MainActor in self?.tick(time) }
        }
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] note in
            let item = note.object as? AVPlayerItem
            Task { @MainActor in
                guard let self, let item, item === self.player.currentItem else { return }
                self.advance(manual: false)
            }
        })
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let info = note.userInfo
            let typeRaw = info?[AVAudioSessionInterruptionTypeKey] as? UInt
            let optionsRaw = info?[AVAudioSessionInterruptionOptionKey] as? UInt
            Task { @MainActor in self?.handleInterruption(typeRaw: typeRaw, optionsRaw: optionsRaw) }
        })
        observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
            let reasonRaw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            Task { @MainActor in
                // Se desconectaron los audífonos: pausa, como cualquier app de música.
                if let reasonRaw, AVAudioSession.RouteChangeReason(rawValue: reasonRaw) == .oldDeviceUnavailable {
                    self?.pause()
                }
            }
        })
    }

    private func handleInterruption(typeRaw: UInt?, optionsRaw: UInt?) {
        guard let typeRaw, let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else { return }
        switch type {
        case .began:
            resumeAfterInterruption = isPlaying
            isPlaying = false
            updateNowPlaying()
        case .ended:
            // Solo sigue si estaba sonando: una llamada no debe encender música que estaba en pausa.
            let shouldResume = optionsRaw.map { AVAudioSession.InterruptionOptions(rawValue: $0).contains(.shouldResume) } ?? false
            if resumeAfterInterruption && shouldResume { resume() }
            resumeAfterInterruption = false
        @unknown default:
            break
        }
    }

    private func configureRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.playCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.resume() }
            return .success
        }
        c.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.pause() }
            return .success
        }
        c.togglePlayPauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.toggle() }
            return .success
        }
        c.nextTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.next() }
            return .success
        }
        c.previousTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.previous() }
            return .success
        }
        c.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            let position = event.positionTime
            Task { @MainActor in self?.seek(to: position) }
            return .success
        }
        c.skipForwardCommand.isEnabled = false
        c.skipBackwardCommand.isEnabled = false
    }

    private func updateNowPlaying() {
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: track.displayArtist,
            MPMediaItemPropertyAlbumTitle: track.displayAlbum,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTime,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
        ]
        if let image = library?.artwork(for: track) {
            info[MPMediaItemPropertyArtwork] = Self.makeArtwork(image)
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /// iOS pide la portada desde otro hilo: el cierre no debe quedar atado al hilo principal.
    nonisolated private static func makeArtwork(_ image: UIImage) -> MPMediaItemArtwork {
        MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }
}
