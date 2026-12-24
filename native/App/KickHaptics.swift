import CoreHaptics
import Foundation

/// Vibración con el bombo. Apagada de fábrica: mientras no se active en Ajustes, el motor háptico no
/// se crea. Los golpes vienen del mismo análisis que mueve los visuales.
@MainActor
final class KickHaptics {
    private var engine: CHHapticEngine?
    private var kicks: (id: String, hits: [(time: Double, force: Float)])?
    private var next = 0
    private var scheduledTo = -1.0
    private(set) var enabled = false
    static var supported: Bool { CHHapticEngine.capabilitiesForHardware().supportsHaptics }

    func set(enabled on: Bool) {
        enabled = on && Self.supported
        if !enabled { stop() }
    }

    func setKicks(id: String, _ raw: [[Double]]) {
        kicks = (id, raw.prefix(6000).compactMap { $0.count == 2 && $0[0].isFinite ? ($0[0], Float(max(0, min(1, $0[1])))) : nil })
        scheduledTo = -1
    }

    func prepare(_ id: String) { if kicks?.id != id { scheduledTo = -1 } }

    /// `heard`: el segundo de la canción que se está oyendo ahora. Programa los golpes del siguiente medio segundo.
    func follow(id: String, heard: Double) {
        guard enabled, let kicks, kicks.id == id else { return }
        let horizon = heard + 0.5
        if scheduledTo < 0 || heard > scheduledTo + 0.3 || scheduledTo > horizon + 0.3 { // empezó, se adelantó o se regresó
            scheduledTo = heard
            next = kicks.hits.firstIndex { $0.time > heard } ?? kicks.hits.count
        }
        var events: [CHHapticEvent] = []
        while next < kicks.hits.count, kicks.hits[next].time <= horizon {
            let hit = kicks.hits[next]
            next += 1
            guard hit.time > heard else { continue }
            events.append(CHHapticEvent(eventType: .hapticTransient, parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.3 + 0.7 * hit.force),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.2),
            ], relativeTime: hit.time - heard))
        }
        scheduledTo = horizon
        guard !events.isEmpty, let engine = running(), let pattern = try? CHHapticPattern(events: events, parameters: []),
              let player = try? engine.makePlayer(with: pattern) else { return }
        try? player.start(atTime: CHHapticTimeImmediate)
    }

    private func running() -> CHHapticEngine? {
        if let engine { return engine }
        guard let made = try? CHHapticEngine() else { return nil }
        made.playsHapticsOnly = true
        made.isAutoShutdownEnabled = true
        made.stoppedHandler = { [weak self] _ in Task { @MainActor in self?.engine = nil } }
        made.resetHandler = { [weak self] in Task { @MainActor in self?.engine = nil } }
        guard (try? made.start()) != nil else { return nil }
        engine = made
        return made
    }

    /// En segundo plano o en pausa no vibra.
    func rest() {
        scheduledTo = -1
        engine?.stop()
        engine = nil
    }

    func stop() { rest(); if !enabled { kicks = nil } }
}
