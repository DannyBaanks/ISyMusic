import Foundation
import ISyMusicCore

/// La herramienta «leer página» del chat. Solo GET por https a sitios públicos, sin cookies, y solo
/// devuelve texto. Quien pide permiso es la página; quien pone estos límites es este lado.
enum PageFetcher {
    private static let limit = 1_500_000

    static func get(_ text: String) async throws -> [String: Any] {
        guard text.count <= 2000, let url = URL(string: text), FetchGuard.allows(url) else {
            throw BridgeError("Solo se pueden abrir páginas públicas con https", code: "BLOCKED")
        }
        let guardian = Guardian()
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 40
        let session = URLSession(configuration: config, delegate: guardian, delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue("text/html,application/json;q=0.9,text/*;q=0.8", forHTTPHeaderField: "Accept")
        request.setValue("es-MX,es;q=0.9,en;q=0.7", forHTTPHeaderField: "Accept-Language")
        request.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ISyMusic/1.0", forHTTPHeaderField: "User-Agent")
        do {
            let (bytes, response) = try await session.bytes(for: request, delegate: guardian)
            guard let http = response as? HTTPURLResponse, let landed = http.url, FetchGuard.allows(landed) else {
                throw BridgeError("La página llevaba a una dirección privada", code: "BLOCKED")
            }
            let type = http.value(forHTTPHeaderField: "Content-Type") ?? ""
            guard FetchGuard.allows(contentType: type) else { throw BridgeError("Esa dirección no es una página de texto", code: "TYPE") }
            var data = Data(), cut = false
            data.reserveCapacity(65_536)
            for try await byte in bytes {
                data.append(byte)
                if data.count >= limit { cut = true; break }
            }
            // Un nombre público puede apuntar a una dirección de casa: lo que cuenta es a dónde se conectó.
            if guardian.reachedOwnNetwork { throw BridgeError("La página llevaba a una dirección privada", code: "BLOCKED") }
            let latin = type.lowercased().contains("iso-8859-1") || type.lowercased().contains("windows-1252")
            let body = (latin ? String(data: data, encoding: .windowsCP1252) : nil) ?? String(decoding: data, as: UTF8.self)
            return ["status": http.statusCode, "url": landed.absoluteString, "type": type, "text": body, "cut": cut]
        } catch let error as BridgeError { throw error } catch {
            throw BridgeError(guardian.reachedOwnNetwork ? "La página llevaba a una dirección privada" : "No pude abrir esa página",
                              code: guardian.reachedOwnNetwork ? "BLOCKED" : "NETWORK")
        }
    }

    private final class Guardian: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        private let lock = NSLock()
        private var own = false
        var reachedOwnNetwork: Bool { lock.withLock { own } }

        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest) async -> URLRequest? {
            request.url.map(FetchGuard.allows) == true ? request : nil
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics) {
            let reached = metrics.transactionMetrics.contains { t in
                !t.isProxyConnection && t.remoteAddress.map(Hosts.isOwnNetwork) == true
            }
            if reached { lock.withLock { own = true } }
        }
    }
}
