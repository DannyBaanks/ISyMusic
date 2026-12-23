import AVFoundation
import CryptoKit
import Foundation
import UIKit
import UniformTypeIdentifiers

/// Extensiones que se importan aunque iOS no las marque como audio.
private let audioFileExtensions: Set<String> = ["mp3", "m4a", "m4b", "aac", "mp4", "wav", "aif", "aiff", "caf", "flac", "alac"]

/// Biblioteca local: copia los archivos dentro de la app (Documentos/Música), guarda el catálogo en
/// Application Support y nunca toca los archivos originales.
@MainActor
final class Library: ObservableObject {
    @Published private(set) var tracks: [Track] = []
    @Published private(set) var favorites: Set<String> = []
    @Published private(set) var recent: [String] = []
    @Published private(set) var isImporting = false
    @Published private(set) var importProgress = ""
    @Published var importMessage: String?

    let musicDirectory: URL
    let artworkDirectory: URL
    private let stateURL: URL
    private let previousStateURL: URL
    private var pendingImports: [URL] = []
    private let artworkCache = NSCache<NSString, UIImage>()

    init() {
        let fm = FileManager.default
        let documents = fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("ISyMusic", isDirectory: true)
        musicDirectory = documents.appendingPathComponent("Música", isDirectory: true)
        artworkDirectory = support.appendingPathComponent("Portadas", isDirectory: true)
        stateURL = support.appendingPathComponent("biblioteca.json")
        previousStateURL = support.appendingPathComponent("biblioteca-anterior.json")
        for dir in [musicDirectory, artworkDirectory] {
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        load()
    }

    // MARK: - Lecturas

    var sortedTracks: [Track] {
        tracks.sorted { Text2.sortKey($0.title) < Text2.sortKey($1.title) }
    }

    var artists: [String] {
        Array(Set(tracks.map(\.displayArtist))).sorted { Text2.sortKey($0) < Text2.sortKey($1) }
    }

    var albums: [AlbumRoute] {
        let keys = Set(tracks.map { AlbumRoute(album: $0.displayAlbum, artist: $0.displayArtist) })
        return keys.sorted { Text2.sortKey($0.album) < Text2.sortKey($1.album) }
    }

    var favoriteTracks: [Track] { sortedTracks.filter { favorites.contains($0.id) } }

    var recentTracks: [Track] {
        let byId = Dictionary(uniqueKeysWithValues: tracks.map { ($0.id, $0) })
        return recent.compactMap { byId[$0] }
    }

    var newestTracks: [Track] {
        Array(tracks.sorted { $0.addedAt > $1.addedAt }.prefix(12))
    }

    func tracks(byArtist name: String) -> [Track] {
        tracks.filter { $0.displayArtist == name }
            .sorted { (Text2.sortKey($0.displayAlbum), Text2.sortKey($0.title)) < (Text2.sortKey($1.displayAlbum), Text2.sortKey($1.title)) }
    }

    func tracks(inAlbum route: AlbumRoute) -> [Track] {
        tracks.filter { $0.displayAlbum == route.album && $0.displayArtist == route.artist }
            .sorted { Text2.sortKey($0.title) < Text2.sortKey($1.title) }
    }

    func search(_ query: String) -> [Track] {
        let q = Text2.sortKey(query.trimmingCharacters(in: .whitespacesAndNewlines))
        guard !q.isEmpty else { return [] }
        return sortedTracks.filter {
            Text2.sortKey($0.title).contains(q) || Text2.sortKey($0.artist).contains(q) || Text2.sortKey($0.album).contains(q)
        }
    }

    func fileURL(for track: Track) -> URL {
        musicDirectory.appendingPathComponent(track.fileName)
    }

    func artwork(for track: Track) -> UIImage? {
        guard let name = track.artworkFileName else { return nil }
        if let cached = artworkCache.object(forKey: name as NSString) { return cached }
        let url = artworkDirectory.appendingPathComponent(name)
        guard let image = UIImage(contentsOfFile: url.path) else { return nil }
        artworkCache.setObject(image, forKey: name as NSString)
        return image
    }

    func isFavorite(_ id: String) -> Bool { favorites.contains(id) }

    var storageBytes: Int64 {
        tracks.reduce(Int64(0)) { sum, track in
            let size = (try? FileManager.default.attributesOfItem(atPath: fileURL(for: track).path)[.size] as? NSNumber)?.int64Value ?? 0
            return sum + size
        }
    }

    // MARK: - Cambios

    func toggleFavorite(_ id: String) {
        if favorites.contains(id) { favorites.remove(id) } else { favorites.insert(id) }
        save()
    }

    func recordPlay(_ id: String) {
        recent.removeAll { $0 == id }
        recent.insert(id, at: 0)
        if recent.count > 30 { recent.removeLast(recent.count - 30) }
        save()
    }

    func delete(_ track: Track) {
        removeFiles(of: track)
        tracks.removeAll { $0.id == track.id }
        favorites.remove(track.id)
        recent.removeAll { $0 == track.id }
        save()
    }

    func deleteAll() {
        for track in tracks { removeFiles(of: track) }
        tracks = []
        favorites = []
        recent = []
        save()
        try? FileManager.default.removeItem(at: previousStateURL)
    }

    private func removeFiles(of track: Track) {
        let fm = FileManager.default
        try? fm.removeItem(at: fileURL(for: track))
        if let art = track.artworkFileName {
            try? fm.removeItem(at: artworkDirectory.appendingPathComponent(art))
            artworkCache.removeObject(forKey: art as NSString)
        }
    }

    // MARK: - Importar

    /// Importa archivos o carpetas completas (desde el selector de Archivos o "Abrir en").
    func importItems(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        // iOS entrega de uno en uno los archivos de "Abrir en": los que llegan a media importación esperan su turno.
        pendingImports.append(contentsOf: urls)
        guard !isImporting else { return }
        isImporting = true
        importProgress = "Preparando…"
        Task {
            var added = 0, duplicates = 0, failed = 0
            while !pendingImports.isEmpty {
                let url = pendingImports.removeFirst()
                let scoped = url.startAccessingSecurityScopedResource()
                let files = Self.audioFiles(in: url)
                for (n, file) in files.enumerated() {
                    importProgress = "Importando \(n + 1) de \(files.count)…"
                    switch await importFile(file) {
                    case .added: added += 1
                    case .duplicate: duplicates += 1
                    case .failed: failed += 1
                    }
                }
                if scoped { url.stopAccessingSecurityScopedResource() }
                // Lo que llega por "Abrir en" se copia a Documentos/Inbox; ya no hace falta.
                if url.path.contains("/Documents/Inbox/") { try? FileManager.default.removeItem(at: url) }
            }
            isImporting = false
            importProgress = ""
            save()
            importMessage = Self.summary(added: added, duplicates: duplicates, failed: failed)
        }
    }

    private enum ImportResult { case added, duplicate, failed }

    private func importFile(_ source: URL) async -> ImportResult {
        guard let hash = await Task.detached(priority: .userInitiated, operation: { try? Self.sha256(of: source) }).value else {
            return .failed
        }
        // La canción ya está. Si alguien borró su archivo, se vuelve a copiar en el mismo lugar y conserva sus datos.
        if let known = tracks.first(where: { $0.id == hash }) {
            let url = fileURL(for: known)
            if FileManager.default.fileExists(atPath: url.path) { return .duplicate }
            return await Self.copy(source, to: url) ? .added : .failed
        }

        // Un archivo que ya vive en la carpeta de la app se da de alta ahí mismo, sin otra copia.
        let inPlace = source.deletingLastPathComponent().resolvingSymlinksInPath() == musicDirectory.resolvingSymlinksInPath()
        let fileName = inPlace ? source.lastPathComponent : "\(hash.prefix(12))-\(Self.safeName(source.lastPathComponent))"
        let destination = musicDirectory.appendingPathComponent(fileName)
        if !inPlace {
            guard await Self.copy(source, to: destination) else { return .failed }
        }

        let meta = await Self.readMetadata(destination)
        guard meta.isPlayable else {
            if !inPlace { try? FileManager.default.removeItem(at: destination) }
            return .failed
        }

        var artworkName: String?
        if let data = meta.artwork, UIImage(data: data) != nil {
            let name = "\(hash).img"
            if (try? data.write(to: artworkDirectory.appendingPathComponent(name), options: .atomic)) != nil {
                artworkName = name
            }
        }

        let fallbackTitle = source.deletingPathExtension().lastPathComponent
        tracks.append(Track(
            id: hash,
            title: meta.title?.nonEmpty ?? fallbackTitle,
            artist: meta.artist?.nonEmpty ?? "",
            album: meta.album?.nonEmpty ?? "",
            duration: meta.duration,
            fileName: fileName,
            artworkFileName: artworkName,
            addedAt: Date()
        ))
        return .added
    }

    nonisolated private static func copy(_ source: URL, to destination: URL) async -> Bool {
        await Task.detached(priority: .userInitiated) { () -> Bool in
            let fm = FileManager.default
            try? fm.removeItem(at: destination)
            do { try fm.copyItem(at: source, to: destination); return true } catch { return false }
        }.value
    }

    nonisolated static func audioFiles(in url: URL) -> [URL] {
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else { return [] }
        if !isDirectory.boolValue { return isAudio(url) ? [url] : [] }
        guard let walker = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]) else { return [] }
        var files: [URL] = []
        for case let file as URL in walker where isAudio(file) { files.append(file) }
        return files.sorted { $0.path < $1.path }
    }

    nonisolated static func isAudio(_ url: URL) -> Bool {
        if audioFileExtensions.contains(url.pathExtension.lowercased()) { return true }
        return UTType(filenameExtension: url.pathExtension)?.conforms(to: .audio) ?? false
    }

    nonisolated static func sha256(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while true {
            let chunk = try handle.read(upToCount: 1 << 20) ?? Data()
            if chunk.isEmpty { break }
            hasher.update(data: chunk)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    nonisolated static func safeName(_ name: String) -> String {
        let bad = CharacterSet(charactersIn: "/\\:?%*|\"<>")
        return name.components(separatedBy: bad).joined(separator: "_")
    }

    struct FileMetadata {
        var title: String?
        var artist: String?
        var album: String?
        var duration: Double = 0
        var artwork: Data?
        var isPlayable = false
    }

    nonisolated static func readMetadata(_ url: URL) async -> FileMetadata {
        let asset = AVURLAsset(url: url)
        var meta = FileMetadata()
        meta.isPlayable = (try? await asset.load(.isPlayable)) ?? false
        if let duration = try? await asset.load(.duration), duration.seconds.isFinite {
            meta.duration = duration.seconds
        }
        let items = (try? await asset.load(.commonMetadata)) ?? []
        for item in items {
            guard let key = item.commonKey else { continue }
            switch key {
            case .commonKeyTitle: meta.title = try? await item.load(.stringValue)
            case .commonKeyArtist: meta.artist = try? await item.load(.stringValue)
            case .commonKeyAlbumName: meta.album = try? await item.load(.stringValue)
            case .commonKeyArtwork: meta.artwork = try? await item.load(.dataValue)
            default: break
            }
        }
        return meta
    }

    static func summary(added: Int, duplicates: Int, failed: Int) -> String {
        var parts: [String] = []
        parts.append(added == 1 ? "Se importó 1 canción." : "Se importaron \(added) canciones.")
        if duplicates > 0 { parts.append(duplicates == 1 ? "1 ya estaba en la app." : "\(duplicates) ya estaban en la app.") }
        if failed > 0 { parts.append(failed == 1 ? "1 archivo no se pudo leer." : "\(failed) archivos no se pudieron leer.") }
        return parts.joined(separator: " ")
    }

    // MARK: - Guardar

    private func load() {
        let fm = FileManager.default
        guard fm.fileExists(atPath: stateURL.path) || fm.fileExists(atPath: previousStateURL.path) else { return }
        let state: LibraryState
        if let current = Self.readState(stateURL) {
            state = current
            // Última copia que se pudo leer: es el respaldo si el catálogo se daña.
            if let data = try? Data(contentsOf: stateURL) { try? data.write(to: previousStateURL, options: .atomic) }
        } else {
            // Un catálogo ilegible nunca se pisa en silencio: se aparta y se usa la copia anterior.
            let damaged = stateURL.deletingLastPathComponent().appendingPathComponent("biblioteca-dañada.json")
            try? fm.removeItem(at: damaged)
            try? fm.moveItem(at: stateURL, to: damaged)
            guard let previous = Self.readState(previousStateURL) else {
                // Sin copia que leer, la lista se rehace con la música que sigue guardada en la app.
                importItems([musicDirectory])
                return
            }
            state = previous
            importMessage = "El catálogo estaba dañado y recuperé la copia anterior. Si falta algo reciente, impórtalo otra vez."
        }
        // Si alguien borró un archivo desde la app Archivos, la canción sale del catálogo.
        tracks = state.tracks.filter { fm.fileExists(atPath: musicDirectory.appendingPathComponent($0.fileName).path) }
        let ids = Set(tracks.map(\.id))
        favorites = state.favorites.intersection(ids)
        recent = state.recent.filter { ids.contains($0) }
    }

    private static func readState(_ url: URL) -> LibraryState? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(LibraryState.self, from: data)
    }

    private func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let state = LibraryState(tracks: tracks, favorites: favorites, recent: recent)
        guard let data = try? encoder.encode(state) else { return }
        try? data.write(to: stateURL, options: .atomic)
    }
}

extension String {
    var nonEmpty: String? {
        let t = trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }
}
