import SwiftUI

/// La misma paleta sobria de la PWA: grafito, naranja para lo que suena y verde salvia para confirmar.
enum Theme {
    static let background = Color(hex: 0x0E0E10)
    static let surface = Color(hex: 0x17171A)
    static let surfaceRaised = Color(hex: 0x222226)
    static let text = Color(hex: 0xF2EFE9)
    static let secondaryText = Color(hex: 0xA8A5A0)
    static let accent = Color(hex: 0xE07A4F)
    static let ok = Color(hex: 0x7FB894)
    static let danger = Color(hex: 0xE26A5F)
}

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }
}
