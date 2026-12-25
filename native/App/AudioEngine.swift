import AVFoundation
import ISyMusicCore
import MediaPlayer
import UIKit

/// El sonido de ISyMusic fuera de la página: archivo → ecualizador → limitador → bocina o audífonos.
/// Por eso el ecualizador sigue puesto con la pantalla bloqueada, donde iOS detiene el audio de la web.
/// También decide la siguiente canción, porque en segundo plano la página está congelada.
@MainActor
final class AudioEngine {
    private struct Segment {
        let token: Int, file: AVAudioFile
        var item: QueueItem, windowIndex: Int
        let startFrame: AVAudioFramePosition, frames: AVAudioFramePosition
        /// Cuándo empieza, en segundos del reloj del nodo.
        let nodeStart: Double
        var startSeconds: Double { Double(startFrame) / file.processingFormat.sampleRate }
        var seconds: Double { Double(frames) / file.processingFormat.sampleRate }
        var duration: Double { Double(file.length) / file.processingFormat.sampleRate }
    }

    let store = AudioStore()
    let haptics = KickHaptics()
    var send: ([String: Any]) -> Void = { _ in }

    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    /// Recibe cualquier formato y lo entrega siempre igual: el ecualizador y el limitador nunca se vuelven a conectar.
    private let intake = AVAudioMixerNode()
    private let eq = AVAudioUnitEQ(numberOfBands: EqualizerSettings.bands.count)
    private let limiter = AVAudioUnitEffect(audioComponentDescription: AudioComponentDescription(
        componentType: kAudioUnitType_Effect, componentSubType: kAudioUnitSubType_PeakLimiter,
        componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0))

    private var window = PlayWindow()
    private var file: AVAudioFile?
    private var item: QueueItem?
    private var segments: [Segment] = []
    private var token = 0
    private var lastPosition = 0.0
    private var listened = 0.0
    private var wantsPlay = false
    private var format: AVAudioFormat?
    private var timer: Timer?
    private var ticks = 0
    private var log: [[String: Any]] = []
    private var logCount = 0
    private var resumeAfterInterruption = false
    private var ownsNowPlaying = false
    private var artwork: (id: String, art: MPMediaItemArtwork)?
    private var settings = EqualizerSettings()

    private var foreground: Bool { UIApplication.shared.applicationState != .background }
    var isPlaying: Bool { wantsPlay }

    init() {
        engine.attach(node)
        engine.attach(intake)
        engine.attach(eq)
        engine.attach(limiter)
        for (band, hz) in zip(eq.bands, EqualizerSettings.bands) {
            band.filterType = hz == EqualizerSettings.bands.first ? .lowShelf : hz == EqualizerSettings.bands.last ? .highShelf : .parametric
            band.frequency = Float(hz)
            band.bandwidth = Float(EqualizerSettings.bandwidth)
            band.gain = 0
            band.bypass = false
        }
        wire()
        apply(settings)
        observe()
        configureCommands()
    }

    // MARK: - Ecualizador

    func apply(_ next: EqualizerSettings) {
        settings = next.clamped
        for (band, gain) in zip(eq.bands, settings.gains) { band.gain = Float(gain) }
        eq.globalGain = Float(settings.preamp)
        eq.bypass = !settings.on
        // Al subir bandas la mezcla puede pasarse del máximo: el limitador evita que truene.
        limiter.bypass = !settings.on
    }

    // MARK: - Página → reproductor

    func setWindow(_ next: PlayWindow) {
        window = next
        let near = next.items.dropFirst(max(0, next.index)).filter { !$0.external }.prefix(4)
        store.trim(keeping: next.items.map(\.id), near: near.map(\.id))
        // La que suena conserva su sonido; solo cambia su lugar en la cola.
        if let current = window.current, current.id == item?.id { item = current }
        guard segments.count > 1 else { return }
        if let i = plannedNext(), window.items[i].id == segments[1].item.id {
            segments[1].item = window.items[i]
            segments[1].windowIndex = i
        } else { restart() }
    }

    func load(_ next: QueueItem, at seconds: Double) throws -> Double {
        guard let url = store.url(for: next.id) else { throw BridgeError("Falta el archivo", code: "MISSING") }
        let opened = try open(url)
        halt()
        wantsPlay = false
        item = next
        file = opened
        listened = 0
        artwork = nil
        if let i = window.items.firstIndex(where: { $0.qi == next.qi && $0.id == next.id }) { window.index = i }
        let duration = Double(opened.length) / opened.processingFormat.sampleRate
        lastPosition = max(0, min(seconds, duration))
        store.touch(next.id)
        haptics.prepare(next.id)
        updateNowPlaying()
        return duration
    }

    private func open(_ url: URL) throws -> AVAudioFile {
        guard let opened = try? AVAudioFile(forReading: url), opened.length > 0,
              opened.processingFormat.sampleRate > 0, (1...2).contains(opened.processingFormat.channelCount) else {
            throw BridgeError("Este formato no pasa por el ecualizador", code: "UNSUPPORTED")
        }
        return opened
    }

    func play() throws {
        guard file != nil else { throw BridgeError("No hay canción cargada", code: "EMPTY") }
        try start()
        report()
    }

    private func start() throws {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
            if segments.isEmpty { schedule(from: lastPosition) }
            if !engine.isRunning { engine.prepare(); try engine.start() }
        } catch {
            halt()
            wantsPlay = false
            throw BridgeError("iOS no dejó iniciar el audio", code: "SESSION")
        }
        guard engine.isRunning else { halt(); wantsPlay = false; throw BridgeError("iOS no dejó iniciar el audio", code: "SESSION") }
        node.play()
        wantsPlay = true
        ownsNowPlaying = true
        startTimer()
        updateNowPlaying()
    }

    func pause() {
        lastPosition = position
        wantsPlay = false
        halt()
        engine.pause()
        updateNowPlaying()
        report()
    }

    func seek(to seconds: Double) {
        guard let file else { return }
        let duration = Double(file.length) / file.processingFormat.sampleRate
        restart(at: max(0, min(seconds, duration)))
        report()
    }

    func unload() {
        halt()
        wantsPlay = false
        file = nil
        item = nil
        lastPosition = 0
        releaseNowPlaying()
        haptics.stop()
    }

    /// Vuelve a programar, aquí mismo o en otro segundo: al mover la barra o si cambió la que sigue.
    private func restart(at seconds: Double? = nil) {
        let playing = wantsPlay, target = seconds ?? position
        halt()
        lastPosition = target
        guard playing else { return updateNowPlaying() }
        do { try start() } catch { report() }
    }

    private func halt() {
        token += 1
        segments = []
        node.stop()
        stopTimer()
    }

    // MARK: - Programar

    /// La parte fija del camino. Se conecta una vez (y otra si iOS reinicia el audio).
    private func wire() {
        engine.stop()
        let fixed = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 2)
        engine.connect(intake, to: eq, format: fixed)
        engine.connect(eq, to: limiter, format: fixed)
        engine.connect(limiter, to: engine.mainMixerNode, format: fixed)
        format = nil
    }

    private func connect(_ next: AVAudioFormat) {
        guard format != next else { return }
        // También en pausa: `pause()` deja el motor preparado, y cambiar ahí el formato cierra la app.
        engine.stop()
        engine.connect(node, to: intake, format: next)
        format = next
    }

    private func schedule(from seconds: Double) {
        guard let file, let item else { return }
        connect(file.processingFormat)
        let rate = file.processingFormat.sampleRate
        let start = min(max(0, AVAudioFramePosition(seconds * rate)), max(0, file.length - 1))
        enqueue(item, index: window.index, file: file, startFrame: start, nodeStart: 0)
    }

    private func enqueue(_ item: QueueItem, index: Int, file: AVAudioFile, startFrame: AVAudioFramePosition, nodeStart: Double) {
        token += 1
        let mine = token
        let frames = file.length - startFrame
        segments.append(Segment(token: mine, file: file, item: item, windowIndex: index, startFrame: startFrame, frames: frames, nodeStart: nodeStart))
        node.scheduleSegment(file, startingFrame: startFrame, frameCount: AVAudioFrameCount(frames), at: nil,
                             completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in self?.segmentEnded(mine) }
        }
    }

    private func plannedNext() -> Int? {
        guard case .play(let i) = window.next(auto: true, foreground: foreground, has: store.has) else { return nil }
        return i
    }

    /// Deja lista la siguiente en el mismo nodo unos segundos antes del final: así pasan sin silencio
    /// las canciones de un disco continuo. Solo se puede si las dos tienen el mismo formato.
    private func queueFollowing() {
        guard segments.count == 1, let now = segments.first, now.seconds - (position - now.startSeconds) < 8,
              let i = plannedNext(), let url = store.url(for: window.items[i].id), let next = try? open(url),
              next.processingFormat == now.file.processingFormat else { return }
        enqueue(window.items[i], index: i, file: next, startFrame: 0, nodeStart: now.nodeStart + now.seconds)
    }

    private func segmentEnded(_ ended: Int) {
        guard let first = segments.first, first.token == ended else { return }
        note(completed: true)
        segments.removeFirst()
        if let next = segments.first {
            adopt(next.item, index: next.windowIndex, file: next.file)
            announce()
        } else {
            follow(window.next(auto: true, foreground: foreground, has: store.has), auto: true)
        }
    }

    private func follow(_ step: PlayWindow.Step, auto: Bool) {
        switch step {
        case .play(let i):
            guard let url = store.url(for: window.items[i].id), let next = try? open(url) else { return finish(step: "page") }
            halt()
            adopt(window.items[i], index: i, file: next)
            lastPosition = 0
            do { try start() } catch { report() }
            announce()
        case .again:
            halt()
            lastPosition = 0
            listened = 0
            do { try start() } catch { report() }
            announce()
        case .page: finish(step: "page")
        case .finished: finish(step: "finished")
        }
    }

    /// Terminó la canción y aquí no hay más que tocar: la página decide.
    private func finish(step: String) {
        if let file { lastPosition = Double(file.length) / file.processingFormat.sampleRate }
        halt()
        wantsPlay = false
        engine.pause()
        updateNowPlaying()
        send(["type": "ended", "step": step, "log": log, "state": snapshot()])
    }

    private func adopt(_ next: QueueItem, index: Int, file opened: AVAudioFile) {
        window.index = index
        item = next
        file = opened
        listened = 0
        lastPosition = 0
        artwork = nil
        store.touch(next.id)
        haptics.prepare(next.id)
        updateNowPlaying()
    }

    private func note(completed: Bool) {
        guard let item else { return }
        logCount += 1
        log.append(["n": logCount, "id": item.id, "qi": item.qi, "rev": window.rev, "listened": listened,
                    "completed": completed, "at": Date().timeIntervalSince1970 * 1000])
        if log.count > 400 { log.removeFirst(log.count - 400) }
    }

    func acknowledge(_ n: Int) { log.removeAll { ($0["n"] as? Int ?? 0) <= n } }

    // MARK: - Estado

    private var position: Double {
        guard let segment = segments.first else { return lastPosition }
        guard node.isPlaying, let render = node.lastRenderTime, render.isSampleTimeValid || render.isHostTimeValid,
              let time = node.playerTime(forNodeTime: render), time.sampleRate > 0 else { return lastPosition }
        let elapsed = Double(time.sampleTime) / time.sampleRate - segment.nodeStart
        return min(segment.duration, max(segment.startSeconds, segment.startSeconds + elapsed))
    }

    /// Lo que tarda el sonido en llegar al oído (con Bluetooth pueden ser dos o tres décimas).
    private var latency: Double {
        let session = AVAudioSession.sharedInstance()
        return session.outputLatency + session.ioBufferDuration
    }

    func snapshot() -> [String: Any] {
        var out: [String: Any] = ["playing": wantsPlay, "position": position, "latency": latency, "listened": listened,
                                  "at": Date().timeIntervalSince1970 * 1000, "rev": window.rev]
        if let item, let file {
            out["id"] = item.id
            out["qi"] = item.qi
            out["duration"] = Double(file.length) / file.processingFormat.sampleRate
        }
        return out
    }

    func fullState() -> [String: Any] { ["state": snapshot(), "log": log] }
    private func report() { send(["type": "state", "state": snapshot()]) }
    private func announce() { send(["type": "advance", "log": log, "state": snapshot()]) }

    private func startTimer() {
        stopTimer()
        let next = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in Task { @MainActor in self?.tick() } }
        next.tolerance = 0.05
        RunLoop.main.add(next, forMode: .common)
        timer = next
    }

    private func stopTimer() { timer?.invalidate(); timer = nil }

    private func tick() {
        guard wantsPlay else { return }
        let now = position, step = now - lastPosition
        if step > 0, step < 2 { listened += step }
        lastPosition = now
        queueFollowing()
        if foreground, let id = item?.id { haptics.follow(id: id, heard: now - latency) } else { haptics.rest() }
        ticks += 1
        if ticks % 20 == 0 {
            report()
            // Con la pantalla bloqueada: despierta a la página un momento para que pase más canciones.
            if window.needsPage(has: store.has) { send(["type": "need"]) }
        }
    }

    // MARK: - Pantalla bloqueada y Centro de control

    private func updateNowPlaying() {
        guard ownsNowPlaying || wantsPlay, let item, let file else { return }
        ownsNowPlaying = true
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: item.title, MPMediaItemPropertyArtist: item.artist, MPMediaItemPropertyAlbumTitle: item.album,
            MPMediaItemPropertyPlaybackDuration: Double(file.length) / file.processingFormat.sampleRate,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position, MPNowPlayingInfoPropertyPlaybackRate: wantsPlay ? 1.0 : 0.0,
        ]
        if artwork?.id != item.id, let data = store.cover(for: item.id), let image = UIImage(data: data) {
            artwork = (item.id, Self.makeArtwork(image))
        }
        if artwork?.id == item.id { info[MPMediaItemPropertyArtwork] = artwork?.art }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = wantsPlay ? .playing : .paused
    }

    /// iOS pide la portada desde otro hilo.
    nonisolated private static func makeArtwork(_ image: UIImage) -> MPMediaItemArtwork {
        MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    /// Otra cosa va a sonar (YouTube): los controles del sistema dejan de ser de esta canción.
    func releaseNowPlaying() {
        guard ownsNowPlaying else { return }
        ownsNowPlaying = false
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
    }

    func coverArrived(_ id: String) { if item?.id == id { artwork = nil; updateNowPlaying() } }

    private func command(_ step: PlayWindow.Step, name: String) {
        switch step {
        case .page, .finished: send(["type": "command", "name": name])
        case .again: seek(to: 0)
        case .play:
            note(completed: false)
            follow(step, auto: false)
        }
    }

    private func configureCommands() {
        let c = MPRemoteCommandCenter.shared()
        func on(_ command: MPRemoteCommand, _ action: @escaping @MainActor (AudioEngine) -> Void) {
            command.addTarget { [weak self] _ in
                Task { @MainActor in if let self, self.file != nil { action(self) } }
                return .success
            }
        }
        on(c.playCommand) { try? $0.play() }
        on(c.pauseCommand) { $0.pause() }
        on(c.togglePlayPauseCommand) { $0.wantsPlay ? $0.pause() : try? $0.play() }
        on(c.nextTrackCommand) { $0.command($0.window.next(auto: false, foreground: $0.foreground, has: $0.store.has), name: "next") }
        on(c.previousTrackCommand) {
            if $0.position > 3 { return $0.seek(to: 0) }
            $0.command($0.window.previous(foreground: $0.foreground, has: $0.store.has), name: "previous")
        }
        c.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            let time = event.positionTime
            Task { @MainActor in self?.seek(to: time) }
            return .success
        }
        c.skipForwardCommand.isEnabled = false
        c.skipBackwardCommand.isEnabled = false
    }

    // MARK: - Llamadas, audífonos y cambios de salida

    private func observe() {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ object: Any? = nil, _ action: @escaping @MainActor (AudioEngine, [AnyHashable: Any]) -> Void) {
            center.addObserver(forName: name, object: object, queue: .main) { [weak self] note in
                let info = note.userInfo ?? [:]
                MainActor.assumeIsolated { if let self { action(self, info) } }
            }
        }
        on(AVAudioSession.interruptionNotification) { me, info in
            switch (info[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init) {
            case .began:
                me.resumeAfterInterruption = me.wantsPlay
                guard me.wantsPlay else { return }
                me.halt()
                me.wantsPlay = false
                me.updateNowPlaying()
                me.report()
            case .ended:
                let options = AVAudioSession.InterruptionOptions(rawValue: info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
                // Una llamada no debe encender música que estaba en pausa.
                if me.resumeAfterInterruption, options.contains(.shouldResume) { try? me.play() }
                me.resumeAfterInterruption = false
            default: break
            }
        }
        on(AVAudioSession.routeChangeNotification) { me, info in
            let reason = (info[AVAudioSessionRouteChangeReasonKey] as? UInt).flatMap(AVAudioSession.RouteChangeReason.init)
            if reason == .oldDeviceUnavailable, me.wantsPlay { me.pause() } else if me.wantsPlay { me.report() }
        }
        // Al conectar o quitar audífonos el sistema detiene el motor: se vuelve a armar donde iba.
        on(.AVAudioEngineConfigurationChange, engine) { me, _ in
            me.format = nil
            guard me.wantsPlay else { return me.halt() }
            me.halt()
            do { try me.start() } catch { me.report() }
        }
        on(AVAudioSession.mediaServicesWereResetNotification) { me, _ in
            me.halt()
            me.wire()
            me.wantsPlay = false
            me.report()
        }
        on(UIApplication.didEnterBackgroundNotification) { me, _ in me.haptics.rest() }
    }
}
