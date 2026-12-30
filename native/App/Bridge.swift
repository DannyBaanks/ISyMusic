import AVFoundation
import ISyMusicCore
import SwiftUI
import UIKit
import WebKit

/// Lo que la página puede pedirle al iPhone. Pocas órdenes, con nombre, y solo desde ISyMusic en el
/// marco principal: ni YouTube ni ninguna otra página dentro de un iframe llega aquí.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "isymusic"
    static let version = 1
    let audio = AudioEngine()
    let models = ModelClient()
    private let music = MusicImport()
    weak var web: WKWebView?
    private var needing = false

    override init() {
        super.init()
        audio.send = { [weak self] event in self?.emit(event) }
        models.send = { [weak self] event in self?.emit(event) }
    }

    /// La página recargó: lo que estaba escribiendo un modelo ya no tiene quien lo lea. La música sigue.
    func pageReloaded() { models.stopAll(); music.reset() }

    private func emit(_ event: [String: Any]) {
        guard let web, PageGate.isHome(web.url) else { return }
        let need = event["type"] as? String == "need"
        if need {
            if needing { return }
            needing = true
        }
        // callAsyncJavaScript mantiene despierta a la página hasta que termina, también en segundo plano.
        web.callAsyncJavaScript("return await window.__isyNative?.(event)", arguments: ["event": event], in: nil, in: .page) { [weak self] _ in
            if need { self?.needing = false }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard PageGate.trusts(mainFrame: message.frameInfo.isMainFrame, scheme: origin.protocol, host: origin.host, port: origin.port, page: message.webView?.url),
              let body = message.body as? [String: Any], let method = body["m"] as? String else {
            return replyHandler(nil, "FORBIDDEN|Solo ISyMusic puede usar esto")
        }
        let args = body["a"] as? [String: Any] ?? [:]
        Task { @MainActor in
            do { replyHandler(try await self.run(method, args) ?? NSNull(), nil) }
            catch let error as BridgeError { replyHandler(nil, "\(error.code)|\(error.message)") }
            catch { replyHandler(nil, "FAILED|No se pudo completar") }
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, _ value: Any?) throws -> T {
        guard let value, JSONSerialization.isValidJSONObject(value),
              let out = try? JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: value)) else { throw BridgeError("Datos inválidos", code: "BAD") }
        return out
    }

    private func trackID(_ args: [String: Any]) throws -> String {
        guard let id = args["id"] as? String, (1...200).contains(id.utf8.count) else { throw BridgeError("Datos inválidos", code: "BAD") }
        return id
    }

    private func run(_ method: String, _ args: [String: Any]) async throws -> Any? {
        switch method {
        case "hello":
            return ["version": Self.version, "app": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                    "musicImport": true, "haptics": KickHaptics.supported, "state": audio.fullState()] as [String: Any]

        case "music.pick": return try await music.pick()
        case "music.export", "music.read", "music.close": return try await music.run(method, args: args)

        case "audio.has": return audio.store.has(try trackID(args))
        case "audio.put":
            guard let text = args["data"] as? String, text.utf8.count <= 3_000_000, let data = Data(base64Encoded: text),
                  let ext = args["ext"] as? String, let size = args["size"] as? Int, let offset = args["offset"] as? Int else { throw BridgeError("Datos inválidos", code: "BAD") }
            return try audio.store.append(id: try trackID(args), ext: ext, size: size, offset: offset, data: data, soon: args["soon"] as? Bool ?? true)
        case "audio.cover":
            let id = try trackID(args)
            guard let text = args["data"] as? String, let data = Data(base64Encoded: text) else { throw BridgeError("Datos inválidos", code: "BAD") }
            audio.store.saveCover(id: id, data: data)
            audio.coverArrived(id)
            return nil
        case "audio.forget": audio.store.forget(try trackID(args)); return nil
        case "audio.clear": audio.unload(); audio.store.clear(); return nil
        case "audio.load":
            let duration = try audio.load(try decode(QueueItem.self, args["item"]), at: args["at"] as? Double ?? 0)
            return ["duration": duration]
        case "audio.play": try audio.play(); return audio.snapshot()
        case "audio.pause": audio.pause(); return audio.snapshot()
        case "audio.seek": audio.seek(to: args["to"] as? Double ?? 0); return audio.snapshot()
        case "audio.unload": audio.unload(); return nil
        case "audio.release": audio.releaseNowPlaying(); return nil
        case "audio.window": audio.setWindow(try decode(PlayWindow.self, args["window"])); return nil
        case "audio.state": return audio.fullState()
        case "audio.ack": audio.acknowledge(args["n"] as? Int ?? 0); return nil
        case "audio.eq": audio.apply(try decode(EqualizerSettings.self, args["eq"])); return nil

        case "haptics.set": audio.haptics.set(enabled: args["on"] as? Bool ?? false); return audio.haptics.enabled
        case "haptics.kicks": audio.haptics.setKicks(id: try trackID(args), args["kicks"] as? [[Double]] ?? []); return nil

        case "models.profiles": return ProfileStore.describe()
        case "models.edit": return try await edit(args["id"] as? String)
        case "models.pick":
            var profile = try ModelClient.profile(args["id"] as? String)
            guard let model = args["model"] as? String, (1...200).contains(model.count) else { throw BridgeError("Datos inválidos", code: "BAD") }
            profile.model = model
            ProfileStore.save(profile)
            return nil
        case "models.remove": ProfileStore.remove(try ModelClient.profile(args["id"] as? String).id); return nil
        case "models.list": return try await models.models(try ModelClient.profile(args["id"] as? String))
        case "llm.start":
            guard let stream = args["stream"] as? String, let request = args["request"] as? [String: Any] else { throw BridgeError("Datos inválidos", code: "BAD") }
            try models.start(stream: stream, profile: try ModelClient.profile(args["profile"] as? String), body: request)
            return nil
        case "llm.stop": models.stop(args["stream"] as? String ?? ""); return nil

        case "fetch.get": return try await PageFetcher.get(args["url"] as? String ?? "")
        default: throw BridgeError("Esta versión de la app no conoce esa orden", code: "UNKNOWN")
        }
    }

    private func edit(_ id: String?) async throws -> Any? {
        let original = try id.map { try ModelClient.profile($0) }
        guard let host = Self.topController() else { throw BridgeError("No se pudo abrir la pantalla") }
        let saved: ModelProfile? = await withCheckedContinuation { next in
            var controller: UIViewController?
            let sheet = ProviderSheet(original: original, client: models) { profile in
                controller?.dismiss(animated: true)
                next.resume(returning: profile)
            }
            let hosting = UIHostingController(rootView: sheet)
            hosting.isModalInPresentation = true // se cierra con sus botones, para no perder lo escrito
            controller = hosting
            host.present(hosting, animated: true)
        }
        return saved?.id
    }

    static func topController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.flatMap(\.windows).first
        var top = window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }
}
