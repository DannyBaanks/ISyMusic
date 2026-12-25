import Foundation
import ISyMusicCore
import Security

/// Las claves de los proveedores, solo en el llavero de este iPhone. La página nunca las recibe:
/// a lo mucho sabe si hay una guardada.
enum KeyVault {
    private static let service = "dev.isyco.isymusic.provider"

    private static func query(_ id: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: id]
    }

    static func save(_ key: String, for id: String) -> Bool {
        SecItemDelete(query(id) as CFDictionary)
        guard !key.isEmpty else { return true }
        var item = query(id)
        item[kSecValueData as String] = Data(key.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    static func read(_ id: String) -> String? {
        var item = query(id)
        item[kSecReturnData as String] = true
        item[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(item as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(_ id: String) { SecItemDelete(query(id) as CFDictionary) }
}

enum ProfileStore {
    private static let key = "models.profiles.v1"
    static func all() -> [ModelProfile] {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([ModelProfile].self, from: $0) } ?? []
    }
    static func save(_ profile: ModelProfile) {
        var list = all()
        if let i = list.firstIndex(where: { $0.id == profile.id }) { list[i] = profile } else { list.append(profile) }
        UserDefaults.standard.set(try? JSONEncoder().encode(list), forKey: key)
    }
    static func remove(_ id: String) {
        UserDefaults.standard.set(try? JSONEncoder().encode(all().filter { $0.id != id }), forKey: key)
        KeyVault.delete(id)
    }
    static func describe() -> [[String: Any]] {
        all().map { ["id": $0.id, "name": $0.name, "host": $0.host, "model": $0.model, "hasKey": KeyVault.read($0.id) != nil] }
    }
}

/// Habla con cualquier servidor compatible con OpenAI. La página dice qué perfil y qué mensajes; la
/// dirección y la clave salen de aquí, así que ni una página alterada puede mandar la clave a otro lado.
@MainActor
final class ModelClient {
    var send: ([String: Any]) -> Void = { _ in }
    private var streams: [String: Task<Void, Never>] = [:]
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 90
        config.timeoutIntervalForResource = 300
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    private func request(_ profile: ModelProfile, _ path: String, key: String?) throws -> URLRequest {
        guard let base = try? ProviderAddress.normalize(profile.baseURL), let url = URL(string: base + path) else {
            throw BridgeError("La dirección del proveedor no es válida", code: "ADDRESS")
        }
        var request = URLRequest(url: url)
        if let key, !key.isEmpty { request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        return request
    }

    static func profile(_ id: String?) throws -> ModelProfile {
        guard let id, let profile = ProfileStore.all().first(where: { $0.id == id }) else {
            throw BridgeError("Ese modelo ya no está en la lista", code: "PROFILE")
        }
        return profile
    }

    func models(_ profile: ModelProfile, key: String? = nil) async throws -> [String] {
        let key = key ?? KeyVault.read(profile.id)
        var request = try request(profile, "/models", key: key)
        request.timeoutInterval = 30
        request.cachePolicy = .reloadIgnoringLocalCacheData
        do {
            let (data, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else { throw BridgeError(ChatRequest.reason(data, hiding: key), code: "HTTP\(status)") }
            return ChatRequest.modelIDs(data)
        } catch let error as BridgeError { throw error } catch { throw BridgeError("No pude conectar con \(profile.host)", code: "NETWORK") }
    }

    func start(stream id: String, profile: ModelProfile, body raw: [String: Any]) throws {
        guard streams[id] == nil, streams.count < 3 else { throw BridgeError("Espera a que termine la respuesta", code: "BUSY") }
        guard let body = ChatRequest.body(from: raw) else { throw BridgeError("El mensaje es demasiado largo", code: "BODY") }
        let key = KeyVault.read(profile.id)
        var request = try request(profile, "/chat/completions", key: key)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        streams[id] = Task { [weak self, session] in
            var end: [String: Any] = ["type": "llm", "id": id, "done": true]
            do {
                let (bytes, response) = try await session.bytes(for: request)
                let http = response as? HTTPURLResponse
                let status = http?.statusCode ?? 0
                if !(200..<300).contains(status) {
                    var data = Data()
                    for try await byte in bytes { data.append(byte); if data.count >= 32_768 { break } }
                    end["error"] = ["status": status, "message": ChatRequest.reason(data, hiding: key),
                                    "retryAfter": http?.value(forHTTPHeaderField: "Retry-After") ?? ""]
                } else {
                    // Los pedazos se juntan cada 60 ms: mandarlos de uno en uno traba la página.
                    var lines: [String] = [], total = 0, last = Date()
                    for try await line in bytes.lines where line.hasPrefix("data:") {
                        let text = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                        if text == "[DONE]" { break }
                        total += text.utf8.count
                        if total > 4_000_000 { break }
                        lines.append(text)
                        if Date().timeIntervalSince(last) > 0.06 {
                            self?.send(["type": "llm", "id": id, "lines": lines])
                            lines = []
                            last = Date()
                        }
                    }
                    if !lines.isEmpty { self?.send(["type": "llm", "id": id, "lines": lines]) }
                }
            } catch {
                if !Task.isCancelled {
                    end["error"] = ["status": 0, "message": (error as? URLError)?.code == .timedOut ? "timeout" : "network", "retryAfter": ""]
                }
            }
            self?.streams[id] = nil
            self?.send(end)
        }
    }

    func stop(_ id: String) { streams[id]?.cancel() }
    func stopAll() { for task in streams.values { task.cancel() } }
}

/// Un proveedor no redirige: seguir una redirección podría llevar la clave a otro servidor.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? { nil }
}
