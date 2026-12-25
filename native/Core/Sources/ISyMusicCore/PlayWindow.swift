import Foundation

/// Una canción de la cola tal como la manda la página. `qi` es su lugar en la cola completa.
public struct QueueItem: Codable, Equatable, Sendable {
    public let id: String
    public let qi: Int
    public let title: String
    public let artist: String
    public let album: String
    /// Suena dentro de la página (YouTube): el audio nativo no la puede tocar.
    public let external: Bool

    public init(id: String, qi: Int, title: String = "", artist: String = "", album: String = "", external: Bool = false) {
        self.id = id; self.qi = qi; self.title = title; self.artist = artist; self.album = album; self.external = external
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        qi = try c.decode(Int.self, forKey: .qi)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        artist = try c.decodeIfPresent(String.self, forKey: .artist) ?? ""
        album = try c.decodeIfPresent(String.self, forKey: .album) ?? ""
        external = try c.decodeIfPresent(Bool.self, forKey: .external) ?? false
    }
}

public enum RepeatMode: String, Codable, Sendable { case off, all, one }

/// El tramo de la cola que conoce el audio nativo. Con la pantalla bloqueada iOS congela la página,
/// así que el avance entre canciones se decide aquí y la página se pone al día al volver.
public struct PlayWindow: Codable, Equatable, Sendable {
    public var rev: Int
    public var items: [QueueItem]
    public var index: Int
    public var repeatMode: RepeatMode
    /// La cola sigue más allá de este tramo.
    public var more: Bool

    enum CodingKeys: String, CodingKey { case rev, items, index, more, repeatMode = "repeat" }

    public init(rev: Int = 0, items: [QueueItem] = [], index: Int = 0, repeatMode: RepeatMode = .off, more: Bool = false) {
        self.rev = rev; self.items = items; self.index = index; self.repeatMode = repeatMode; self.more = more
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rev = try c.decode(Int.self, forKey: .rev)
        items = try c.decode([QueueItem].self, forKey: .items)
        index = try c.decode(Int.self, forKey: .index)
        repeatMode = try c.decodeIfPresent(RepeatMode.self, forKey: .repeatMode) ?? .off
        more = try c.decodeIfPresent(Bool.self, forKey: .more) ?? false
    }

    public var current: QueueItem? { items.indices.contains(index) ? items[index] : nil }

    public enum Step: Equatable, Sendable {
        /// Toca la canción en ese lugar del tramo.
        case play(Int)
        /// Repetir una: la misma, desde el principio.
        case again
        /// Le toca a la página: es de YouTube o falta pasarle el archivo al audio nativo.
        case page
        /// No queda nada que el audio nativo pueda tocar.
        case finished
    }

    /// Qué sigue. En pantalla, lo que no se puede tocar aquí se le deja a la página; con la pantalla
    /// bloqueada la página no corre, así que se salta a la siguiente que sí esté guardada.
    public func next(auto: Bool, foreground: Bool, has: (String) -> Bool) -> Step {
        if auto && repeatMode == .one { return .again }
        var i = index + 1
        while i < items.count {
            let item = items[i]
            if !item.external && has(item.id) { return .play(i) }
            if foreground { return .page }
            i += 1
        }
        return .finished
    }

    public func previous(foreground: Bool, has: (String) -> Bool) -> Step {
        var i = index - 1
        while i >= 0 {
            let item = items[i]
            if !item.external && has(item.id) { return .play(i) }
            if foreground { return .page }
            i -= 1
        }
        return .again
    }

    /// ¿Hace falta despertar a la página? Sí, si a alguna de las próximas le falta su archivo o si el
    /// tramo se está acabando y la cola sigue.
    public func needsPage(has: (String) -> Bool) -> Bool {
        let following = items.dropFirst(index + 1).filter { !$0.external }
        return following.prefix(4).contains { !has($0.id) } || (more && following.count < 4)
    }
}
