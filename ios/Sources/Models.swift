import Foundation

/// Una canción guardada dentro de la app. Su identidad es el SHA-256 del archivo, como en la PWA:
/// reimportar el mismo archivo no lo duplica.
struct Track: Identifiable, Codable, Hashable {
    var id: String
    var title: String
    var artist: String
    var album: String
    var duration: Double
    var fileName: String
    var artworkFileName: String?
    var addedAt: Date

    var displayArtist: String { artist.isEmpty ? "Artista desconocido" : artist }
    var displayAlbum: String { album.isEmpty ? "Sin álbum" : album }
}

enum RepeatMode: String, Codable {
    case off, all, one

    var next: RepeatMode {
        switch self {
        case .off: return .all
        case .all: return .one
        case .one: return .off
        }
    }

    var symbol: String { self == .one ? "repeat.1" : "repeat" }

    var label: String {
        switch self {
        case .off: return "Repetir: no"
        case .all: return "Repetir: todo"
        case .one: return "Repetir: una"
        }
    }
}

struct LibraryState: Codable {
    var tracks: [Track] = []
    var favorites: Set<String> = []
    var recent: [String] = []
}

struct ArtistRoute: Hashable { let name: String }
struct AlbumRoute: Hashable { let album: String; let artist: String }

enum Text2 {
    /// Clave para ordenar y agrupar sin acentos ni mayúsculas.
    static func sortKey(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: Locale(identifier: "es"))
    }

    /// Letra de la barra A–Z. Lo que no empieza con letra va en "#".
    static func indexLetter(_ s: String) -> String {
        guard let first = sortKey(s.trimmingCharacters(in: .whitespacesAndNewlines)).unicodeScalars.first,
              first.value >= 97, first.value <= 122 else { return "#" }
        return String(Character(first)).uppercased()
    }

    static func time(_ seconds: Double) -> String {
        guard seconds.isFinite, seconds >= 0 else { return "0:00" }
        let total = Int(seconds.rounded(.down))
        return String(format: "%d:%02d", total / 60, total % 60)
    }

    /// Número estable a partir de un texto (para el color de las portadas generadas).
    static func stableHash(_ s: String) -> UInt32 {
        var h: UInt32 = 5381
        for b in s.utf8 { h = (h &* 33) &+ UInt32(b) }
        return h
    }
}
