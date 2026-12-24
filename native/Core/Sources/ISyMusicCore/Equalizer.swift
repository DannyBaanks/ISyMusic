import Foundation

/// Los mismos ajustes que guarda la página (`eq` en IndexedDB): diez bandas y un preamplificador, en dB.
public struct EqualizerSettings: Codable, Equatable, Sendable {
    public static let bands: [Double] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
    /// Q 1.1, como el ecualizador original de la web, dicho en octavas (que es lo que pide AVAudioUnitEQ).
    public static let bandwidth = 1.27

    public var on: Bool
    public var gains: [Double]
    public var preamp: Double

    public init(on: Bool = false, gains: [Double] = Array(repeating: 0, count: 10), preamp: Double = 0) {
        self.on = on; self.gains = gains; self.preamp = preamp
    }

    /// Lo que llega de la página se recorta a lo que ofrecen los controles.
    public var clamped: EqualizerSettings {
        func limit(_ v: Double, _ low: Double, _ high: Double) -> Double { v.isFinite ? min(high, max(low, v)) : 0 }
        let count = Self.bands.count
        let padded = Array((gains + Array(repeating: 0, count: count)).prefix(count))
        return EqualizerSettings(on: on, gains: padded.map { limit($0, -12, 12) }, preamp: limit(preamp, -12, 6))
    }
}
