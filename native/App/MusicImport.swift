import AVFoundation
import MediaPlayer
import UIKit

/// Only exports the user's current picker selection. The web page never supplies a URL or a library ID.
@MainActor
final class MusicImport: NSObject, @MainActor MPMediaPickerControllerDelegate {
    private var pending: CheckedContinuation<[MPMediaItem], Never>?
    private weak var picker: MPMediaPickerController?
    private var session: UUID?
    private var items: [MPMediaItem] = []
    private var exporting: AVAssetExportSession?
    private var output: URL?
    private var reader: FileHandle?
    private var remaining = 0
    private var picking = false

    // LiveContainer replaces Bundle.main with the guest. Check the host before asking iOS
    // for access: a missing purpose string can terminate the process before a reply.
    private var declaresAccess: Bool {
        let key = "NSAppleMusicUsageDescription"
        guard let reason = Bundle.main.object(forInfoDictionaryKey: key) as? String, !reason.isEmpty else { return false }
        guard ProcessInfo.processInfo.environment["LC_HOME_PATH"] != nil else { return true }
        guard let process = Bundle.allBundles.first(where: { $0.bundleURL.lastPathComponent == "LiveProcess.appex" }),
              let reason = process.object(forInfoDictionaryKey: key) as? String, !reason.isEmpty else { return false }
        let host = process.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        return (Bundle(url: host)?.object(forInfoDictionaryKey: key) as? String)?.isEmpty == false
    }

    func pick() async throws -> [String: Any] {
        guard !picking, session == nil else { throw BridgeError("Termina la importación en curso", code: "BUSY") }
        guard declaresAccess else {
            throw BridgeError("No se pudo verificar el permiso de Música del contenedor. Usa Archivos o instala ISyMusic por separado.", code: "HOST")
        }
        picking = true
        defer { picking = false }
        let key = UUID()
        session = key
        defer { if items.isEmpty && session == key { session = nil } }
        let permission = await withCheckedContinuation { next in
            MPMediaLibrary.requestAuthorization { next.resume(returning: $0) }
        }
        guard session == key else { throw cancelled }
        guard permission == .authorized else {
            throw BridgeError("Permite el acceso en Ajustes → Privacidad y seguridad → Contenido multimedia y Apple Music.", code: "PERMISSION")
        }
        guard let top = Bridge.topController(), top.viewIfLoaded?.window != nil, !top.isBeingDismissed else {
            throw BridgeError("Cierra las otras ventanas y vuelve a intentar.", code: "PICKER")
        }
        let selection: [MPMediaItem] = await withCheckedContinuation { next in
            let view = MPMediaPickerController(mediaTypes: .music)
            view.allowsPickingMultipleItems = true
            view.showsCloudItems = false
            view.showsItemsWithProtectedAssets = false
            view.prompt = "Elige canciones descargadas sin protección"
            view.isModalInPresentation = true
            view.delegate = self
            picker = view
            pending = next
            top.present(view, animated: true)
        }
        guard session == key else { throw cancelled }
        items = selection
        return ["session": key.uuidString, "tracks": items.map { item in
            ["title": item.title ?? "", "id": item.persistentID == 0 ? "" : String(item.persistentID)]
        }]
    }

    func mediaPicker(_ mediaPicker: MPMediaPickerController, didPickMediaItems collection: MPMediaItemCollection) {
        if picker === mediaPicker { finishPicking(collection.items) }
    }

    func mediaPickerDidCancel(_ mediaPicker: MPMediaPickerController) {
        if picker === mediaPicker { finishPicking([]) }
    }

    private func finishPicking(_ selection: [MPMediaItem]) {
        picker?.dismiss(animated: true)
        picker = nil
        let next = pending
        pending = nil
        next?.resume(returning: selection)
    }

    private var cancelled: BridgeError { BridgeError("Vuelve a elegir las canciones.", code: "CANCELLED") }

    func run(_ method: String, args: [String: Any]) async throws -> Any? {
        guard let key = session, key.uuidString == args["session"] as? String, !picking else { throw cancelled }
        switch method {
        case "music.close":
            reset()
            return nil
        case "music.export":
            guard exporting == nil, let index = args["index"] as? Int, items.indices.contains(index) else { throw cancelled }
            clearOutput()
            return try await prepare(items[index], key: key)
        case "music.read":
            guard let reader, remaining > 0 else { throw cancelled }
            let length = min(remaining, 512 * 1024)
            guard let data = try reader.read(upToCount: length), data.count == length else {
                throw BridgeError("La copia quedó incompleta. Vuelve a importar.", code: "READ")
            }
            remaining -= length
            if remaining == 0 { clearOutput() }
            return data.base64EncodedString()
        default: throw cancelled
        }
    }

    private func prepare(_ item: MPMediaItem, key: UUID) async throws -> [String: Any] {
        guard !item.hasProtectedAsset, !item.isCloudItem, let url = item.assetURL else {
            throw BridgeError("Elige una canción local sin protección.", code: "UNAVAILABLE")
        }
        let asset = AVURLAsset(url: url)
        guard try await asset.load(.isExportable), try await !asset.load(.hasProtectedContent),
              let job = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else {
            throw BridgeError("iOS no permite exportar esta canción.", code: "UNAVAILABLE")
        }
        guard key == session, exporting == nil else { throw cancelled }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".m4a")
        job.outputFileType = .m4a
        job.outputURL = file
        exporting = job
        await job.export()
        defer {
            if exporting === job { exporting = nil }
            if output != file { try? FileManager.default.removeItem(at: file) }
        }
        guard key == session else { throw cancelled }
        guard job.status == .completed else {
            throw BridgeError("iOS no completó la exportación. Prueba con Archivos.", code: "EXPORT")
        }
        let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size > 0, size <= 128 * 1024 * 1024 else {
            throw BridgeError("Importa esta pista desde Archivos.", code: "SIZE")
        }
        reader = try FileHandle(forReadingFrom: file)
        remaining = size
        output = file
        var result: [String: Any] = ["size": size, "artist": item.artist ?? "", "album": item.albumTitle ?? "",
            "albumArtist": item.albumArtist ?? "", "genre": item.genre ?? "", "trackNo": item.albumTrackNumber,
            "discNo": item.discNumber, "duration": item.playbackDuration]
        if let jpeg = item.artwork?.image(at: CGSize(width: 600, height: 600))?.jpegData(compressionQuality: 0.85),
           jpeg.count <= 1024 * 1024 { result["cover"] = jpeg.base64EncodedString() }
        return result
    }

    private func clearOutput() {
        try? reader?.close()
        reader = nil
        remaining = 0
        if let output { try? FileManager.default.removeItem(at: output) }
        output = nil
    }

    func reset() {
        session = nil
        items = []
        finishPicking([])
        exporting?.cancelExport()
        exporting = nil
        clearOutput()
    }
}
