import CryptoKit
import Foundation

/// Copias de las canciones para el audio nativo. La biblioteca sigue viviendo en la página; aquí solo
/// está lo que suena y lo que sigue, en Caches, y se borra solo al pasar del tope.
final class AudioStore {
    private let folder: URL
    private let limit = 400 * 1024 * 1024
    /// Espacio que se le deja libre al iPhone. Para la que suena y las tres que siguen basta con poco.
    private let reserve = (soon: 40 * 1024 * 1024, later: 600 * 1024 * 1024)
    private var kept: Set<String> = [], near: Set<String> = []
    private var writing: [String: (handle: FileHandle, url: URL, size: Int, received: Int, ext: String)] = [:]
    static let extensions: Set<String> = ["m4a", "mp3", "flac", "wav", "aac", "caf", "mp4"]

    init() {
        folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("isymusic-audio", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for url in files() where url.pathExtension == "part" { try? FileManager.default.removeItem(at: url) }
    }

    private func name(_ id: String) -> String {
        SHA256.hash(data: Data(id.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    private func files() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey])) ?? []
    }

    func url(for id: String) -> URL? {
        let base = folder.appendingPathComponent(name(id))
        return Self.extensions.map { base.appendingPathExtension($0) }.first { FileManager.default.fileExists(atPath: $0.path) }
    }

    func has(_ id: String) -> Bool { url(for: id) != nil }

    /// Recibe la canción por pedazos y en orden; hasta que llega completa no existe para el reproductor.
    func append(id: String, ext: String, size: Int, offset: Int, data: Data, soon: Bool) throws -> Bool {
        guard Self.extensions.contains(ext), size > 0, size <= 512 * 1024 * 1024 else { throw BridgeError("El formato no se puede tocar aquí", code: "UNSUPPORTED") }
        if offset == 0 {
            cancel(id)
            guard makeRoom(for: size, soon: soon) else { throw BridgeError("No hay espacio en el iPhone", code: "FULL") }
            let url = folder.appendingPathComponent(name(id)).appendingPathExtension("part")
            FileManager.default.createFile(atPath: url.path, contents: nil)
            writing[id] = (try FileHandle(forWritingTo: url), url, size, 0, ext)
        }
        guard var w = writing[id], w.received == offset, w.size == size, offset + data.count <= size else {
            cancel(id)
            throw BridgeError("La canción llegó incompleta", code: "RETRY")
        }
        do { try w.handle.write(contentsOf: data) } catch { cancel(id); throw BridgeError("No hay espacio en el iPhone", code: "FULL") }
        w.received += data.count
        writing[id] = w
        guard w.received == size else { return false }
        try? w.handle.close()
        writing[id] = nil
        let target = folder.appendingPathComponent(name(id)).appendingPathExtension(ext)
        try? FileManager.default.removeItem(at: target)
        try FileManager.default.moveItem(at: w.url, to: target)
        return true
    }

    private func cancel(_ id: String) {
        guard let w = writing.removeValue(forKey: id) else { return }
        try? w.handle.close()
        try? FileManager.default.removeItem(at: w.url)
    }

    func saveCover(id: String, data: Data) {
        guard data.count <= 4 * 1024 * 1024 else { return }
        try? data.write(to: folder.appendingPathComponent(name(id)).appendingPathExtension("cover"), options: .atomic)
    }

    func cover(for id: String) -> Data? {
        try? Data(contentsOf: folder.appendingPathComponent(name(id)).appendingPathExtension("cover"))
    }

    func touch(_ id: String) {
        guard var url = url(for: id) else { return }
        var values = URLResourceValues()
        values.contentModificationDate = Date()
        try? url.setResourceValues(values)
    }

    /// Borra lo más viejo hasta volver al tope, sin tocar lo que está en la cola.
    func trim(keeping ids: [String], near next: [String]) {
        kept = Set(ids.map(name))
        near = Set(next.map(name))
        let all = oldestFirst()
        evict(all, freeing: max(all.reduce(0) { $0 + $1.size } - limit, reserve.later - freeSpace()), except: kept)
    }

    private func oldestFirst() -> [(url: URL, size: Int, date: Date)] {
        files().filter { $0.pathExtension != "part" }.map { url in
            let v = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            return (url, v?.fileSize ?? 0, v?.contentModificationDate ?? .distantPast)
        }.sorted { $0.date < $1.date }
    }

    private func evict(_ all: [(url: URL, size: Int, date: Date)], freeing bytes: Int, except keep: Set<String>) {
        var left = bytes
        for file in all where left > 0 && !keep.contains(file.url.deletingPathExtension().lastPathComponent) {
            try? FileManager.default.removeItem(at: file.url)
            left -= file.size
        }
    }

    private func freeSpace() -> Int {
        let fresh = URL(fileURLWithPath: folder.path) // sin valores guardados
        return (try? fresh.resourceValues(forKeys: [.volumeAvailableCapacityKey]))?.volumeAvailableCapacity ?? .max / 2
    }

    /// Con el iPhone casi lleno solo se quedan las que están por sonar.
    private func makeRoom(for size: Int, soon: Bool) -> Bool {
        let need = size + (soon ? reserve.soon : reserve.later)
        if freeSpace() >= need { return true }
        evict(oldestFirst(), freeing: need - freeSpace(), except: soon ? near : kept)
        return freeSpace() >= need
    }

    func forget(_ id: String) {
        cancel(id)
        let key = name(id)
        for url in files() where url.deletingPathExtension().lastPathComponent == key { try? FileManager.default.removeItem(at: url) }
    }

    func clear() {
        for id in Array(writing.keys) { cancel(id) }
        for url in files() { try? FileManager.default.removeItem(at: url) }
    }
}

struct BridgeError: Error {
    let message: String, code: String
    init(_ message: String, code: String = "FAILED") { self.message = message; self.code = code }
}
