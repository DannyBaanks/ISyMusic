import CryptoKit
import Foundation

/// Copias de las canciones para el audio nativo. La biblioteca sigue viviendo en la página; aquí solo
/// está lo que suena y lo que sigue, en Caches, y se borra solo al pasar del tope.
final class AudioStore {
    private let folder: URL
    private let limit = 700 * 1024 * 1024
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
    func append(id: String, ext: String, size: Int, offset: Int, data: Data) throws -> Bool {
        guard Self.extensions.contains(ext), size > 0, size <= 512 * 1024 * 1024 else { throw BridgeError("El formato no se puede tocar aquí", code: "UNSUPPORTED") }
        if offset == 0 {
            cancel(id)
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
    func trim(keeping ids: [String]) {
        let keep = Set(ids.map(name))
        let all = files().filter { $0.pathExtension != "part" }.map { url -> (URL, Int, Date) in
            let v = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            return (url, v?.fileSize ?? 0, v?.contentModificationDate ?? .distantPast)
        }
        var total = all.reduce(0) { $0 + $1.1 }
        for (url, size, _) in all.sorted(by: { $0.2 < $1.2 }) where total > limit {
            if keep.contains(url.deletingPathExtension().lastPathComponent) { continue }
            try? FileManager.default.removeItem(at: url)
            total -= size
        }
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
