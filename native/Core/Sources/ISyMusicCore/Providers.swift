import Foundation

/// Un servidor que habla el API de OpenAI. La clave no va aquí: vive en el llavero del iPhone.
public struct ModelProfile: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public var name: String
    public var baseURL: String
    public var model: String

    public init(id: String = "p" + UUID().uuidString.prefix(8).lowercased(), name: String, baseURL: String, model: String = "") {
        self.id = id; self.name = name; self.baseURL = baseURL; self.model = model
    }

    public var host: String { URL(string: baseURL)?.host ?? baseURL }
}

public struct ProviderPreset: Identifiable, Sendable {
    public let id: String, name: String, baseURL: String, keyHint: String
    /// Los mismos de iSyCode Móvil.
    public static let all: [ProviderPreset] = [
        .init(id: "nvidia", name: "NVIDIA NIM", baseURL: "https://integrate.api.nvidia.com/v1", keyHint: "nvapi-…"),
        .init(id: "openrouter", name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", keyHint: "sk-or-…"),
        .init(id: "gemini", name: "Google Gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", keyHint: "AIza…"),
        .init(id: "xai", name: "xAI · Grok", baseURL: "https://api.x.ai/v1", keyHint: "xai-…"),
        .init(id: "openai", name: "OpenAI API", baseURL: "https://api.openai.com/v1", keyHint: "sk-…"),
    ]
}

/// Tomado de iSyCode Móvil (CustomModelProvider): acepta lo que la gente pega y devuelve la base.
public enum ProviderAddress {
    public enum Failure: LocalizedError, Equatable {
        case invalid, unprotected
        public var errorDescription: String? {
            switch self {
            case .invalid: return "Esa dirección no parece válida. Ejemplo: https://api.ejemplo.com/v1"
            case .unprotected: return "Usa https: con http tu clave viajaría sin protección. http solo se permite en tu propia red."
            }
        }
    }

    public static func normalize(_ raw: String) throws -> String {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw Failure.invalid }
        if !text.contains("://") {
            let host = URL(string: "http://\(text)")?.host ?? ""
            text = (Hosts.isOwnNetwork(host) ? "http://" : "https://") + text
        }
        func trimSlashes() { while text.hasSuffix("/") { text.removeLast() } }
        trimSlashes()
        for ending in ["/chat/completions", "/completions", "/models"] where text.lowercased().hasSuffix(ending) {
            text.removeLast(ending.count)
            break
        }
        trimSlashes()
        guard let parts = URLComponents(string: text), let host = parts.host, !host.isEmpty, parts.user == nil,
              parts.password == nil, parts.query == nil, parts.fragment == nil else { throw Failure.invalid }
        switch parts.scheme?.lowercased() {
        case "https": return text
        case "http":
            guard Hosts.isOwnNetwork(host) else { throw Failure.unprotected }
            return text
        default: throw Failure.invalid
        }
    }
}

/// Lo que la página puede pedirle a un modelo. La dirección y la clave las pone el lado nativo.
public enum ChatRequest {
    static let keys: Set<String> = ["model", "messages", "tools", "tool_choice", "temperature", "max_tokens",
                                    "max_completion_tokens", "reasoning_effort"]
    public static let limit = 1_000_000

    public static func body(from raw: [String: Any]) -> Data? {
        guard let model = raw["model"] as? String, !model.isEmpty, model.count <= 200,
              let messages = raw["messages"] as? [[String: Any]], !messages.isEmpty else { return nil }
        var clean = raw.filter { keys.contains($0.key) }
        clean["stream"] = true
        guard JSONSerialization.isValidJSONObject(clean),
              let data = try? JSONSerialization.data(withJSONObject: clean), data.count <= limit else { return nil }
        return data
    }

    /// El texto de un error del proveedor, corto y sin la clave si la repitió.
    public static func reason(_ data: Data, hiding key: String?) -> String {
        let json = try? JSONSerialization.jsonObject(with: data)
        let root = (json as? [String: Any]) ?? (json as? [[String: Any]])?.first
        let inner = root?["error"]
        var text = ((inner as? [String: Any])?["message"] as? String) ?? (inner as? String) ??
            (root?["message"] as? String) ?? (root?["detail"] as? String) ?? String(decoding: data.prefix(300), as: UTF8.self)
        if let key, key.count >= 6 { text = text.replacingOccurrences(of: key, with: "•••") }
        return String(text.prefix(300))
    }

    /// `{"data":[{"id":…}]}` es la forma de OpenAI; otros contestan una lista suelta o `models`.
    public static func modelIDs(_ data: Data) -> [String] {
        let json = try? JSONSerialization.jsonObject(with: data)
        let root = json as? [String: Any]
        let list = (root?["data"] ?? root?["models"] ?? json) as? [[String: Any]] ?? []
        return list.compactMap { ($0["id"] ?? $0["name"]) as? String }.filter { !$0.isEmpty && $0.count <= 200 }
    }
}
