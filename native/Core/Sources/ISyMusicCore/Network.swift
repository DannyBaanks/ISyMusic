import Foundation

public enum Hosts {
    /// Este aparato, la red local (RFC 1918, enlace local, .local) y Tailscale.
    public static func isOwnNetwork(_ raw: String) -> Bool {
        var host = raw.lowercased()
        if host.hasPrefix("["), host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
        while host.hasSuffix(".") { host.removeLast() }
        if let zone = host.firstIndex(of: "%") { host = String(host[..<zone]) }
        if host.isEmpty || host == "localhost" || !host.contains(".") && !host.contains(":") { return true }
        if [".localhost", ".local", ".internal", ".lan", ".home", ".home.arpa", ".ts.net"].contains(where: host.hasSuffix) { return true }
        if host.contains(":") { return isOwnIPv6(host) }
        guard let n = ipv4(host) else { return false }
        return isOwnIPv4(n)
    }

    /// Dirección IPv4 escrita como la aceptan los navegadores: también en decimal, hexadecimal u octal
    /// («2130706433» y «0x7f.1» son 127.0.0.1).
    static func ipv4(_ host: String) -> UInt32? {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...4).contains(parts.count) else { return nil }
        var numbers: [UInt64] = []
        for part in parts {
            let p = part.lowercased(), n: UInt64?
            if p.hasPrefix("0x") { n = p.count == 2 ? 0 : UInt64(p.dropFirst(2), radix: 16) }
            else if p.count > 1, p.hasPrefix("0") { n = UInt64(p, radix: 8) }
            else { n = UInt64(p) }
            guard let n else { return nil }
            numbers.append(n)
        }
        let last = numbers.removeLast()
        guard numbers.allSatisfy({ $0 < 256 }), last < (1 << (8 * (4 - numbers.count))) as UInt64 else { return nil }
        var value = last
        for (i, n) in numbers.enumerated() { value |= n << UInt64(8 * (3 - i)) }
        return UInt32(value)
    }

    static func isOwnIPv4(_ n: UInt32) -> Bool {
        let a = n >> 24, b = (n >> 16) & 255
        switch (a, b) {
        case (0, _), (10, _), (127, _), (169, 254), (192, 168): return true
        case (172, 16...31), (100, 64...127), (198, 18...19): return true
        default: return a >= 224
        }
    }

    static func isOwnIPv6(_ host: String) -> Bool {
        if host == "::" || host == "::1" { return true }
        // IPv4 dentro de IPv6 (::ffff:10.0.0.1 o 64:ff9b::a00:1).
        if let tail = host.split(separator: ":").last, tail.contains("."), let n = ipv4(String(tail)) { return isOwnIPv4(n) }
        if host.hasPrefix("::ffff:") || host.hasPrefix("64:ff9b:") {
            let words = host.split(separator: ":").suffix(2).compactMap { UInt32($0, radix: 16) }
            return words.count != 2 || isOwnIPv4(words[0] << 16 | words[1])
        }
        guard let first = host.split(separator: ":", omittingEmptySubsequences: false).first,
              let word = UInt16(first, radix: 16) else { return true }
        return word & 0xfe00 == 0xfc00 || word & 0xffc0 == 0xfe80 || word & 0xff00 == 0xff00
    }
}

/// Qué direcciones puede abrir el modelo: páginas públicas por https, sin usuario ni puerto raro.
/// Nunca la computadora, el módem ni nada de la red de casa.
public enum FetchGuard {
    public static func allows(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil, url.port == nil || url.port == 443 else { return false }
        return !Hosts.isOwnNetwork(host)
    }

    /// Un nombre público puede apuntar a la red de casa (rebinding de DNS): si alguna dirección
    /// resuelta es propia, no se abre. Sin direcciones tampoco: cerrado por defecto.
    public static func allows(resolvedAddresses: [String]) -> Bool {
        !resolvedAddresses.isEmpty && resolvedAddresses.allSatisfy { !Hosts.isOwnNetwork($0) }
    }

    public static func allows(contentType: String) -> Bool {
        let type = contentType.split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? ""
        return type.hasPrefix("text/") || type.hasSuffix("+json") || type.hasSuffix("+xml") ||
            ["application/json", "application/xml"].contains(type)
    }
}

/// La única página que puede hablar con el lado nativo: ISyMusic, en el marco principal.
public enum PageGate {
    public static let home = URL(string: "https://dannybaanks.github.io/ISyMusic/")!

    public static func isHome(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", url.host == home.host, url.port == nil || url.port == 443,
              url.user == nil else { return false }
        let path = url.standardized.path
        return path == "/ISyMusic" || path.hasPrefix("/ISyMusic/")
    }

    public static func trusts(mainFrame: Bool, scheme: String, host: String, port: Int, page: URL?) -> Bool {
        mainFrame && scheme == "https" && host == home.host && (port == 0 || port == 443) && isHome(page)
    }
}
