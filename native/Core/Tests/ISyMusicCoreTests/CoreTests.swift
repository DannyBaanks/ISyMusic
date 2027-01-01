import XCTest
@testable import ISyMusicCore

final class CoreTests: XCTestCase {
    private func window(_ specs: [(String, Bool)], at index: Int = 0, _ mode: RepeatMode = .off) -> PlayWindow {
        PlayWindow(rev: 1, items: specs.enumerated().map { QueueItem(id: $1.0, qi: $0, external: $1.1) }, index: index, repeatMode: mode)
    }

    func testNextPlaysTheFollowingSongWhenItsFileIsReady() {
        let w = window([("a", false), ("b", false), ("c", false)])
        XCTAssertEqual(w.next(auto: true, foreground: true) { _ in true }, .play(1))
        XCTAssertEqual(w.next(auto: true, foreground: true) { $0 != "b" }, .page)
        // Con la pantalla bloqueada se salta lo que no está guardado en vez de callarse.
        XCTAssertEqual(w.next(auto: true, foreground: false) { $0 != "b" }, .play(2))
        XCTAssertEqual(w.next(auto: true, foreground: false) { _ in false }, .finished)
    }

    func testYouTubeIsLeftToThePageAndSkippedWhenLocked() {
        let w = window([("a", false), ("yt", true), ("c", false)])
        XCTAssertEqual(w.next(auto: true, foreground: true) { _ in true }, .page)
        XCTAssertEqual(w.next(auto: true, foreground: false) { _ in true }, .play(2))
    }

    func testRepeatOneOnlyHoldsOnNaturalEnd() {
        let w = window([("a", false), ("b", false)], .one)
        XCTAssertEqual(w.next(auto: true, foreground: false) { _ in true }, .again)
        XCTAssertEqual(w.next(auto: false, foreground: false) { _ in true }, .play(1))
    }

    func testPreviousAndReadyCount() {
        let w = window([("a", false), ("yt", true), ("c", false), ("d", false), ("e", false)], at: 2)
        XCTAssertEqual(w.previous(foreground: false) { _ in true }, .play(0))
        XCTAssertEqual(w.previous(foreground: true) { _ in true }, .page)
        XCTAssertEqual(window([("a", false)]).previous(foreground: true) { _ in true }, .again)
        XCTAssertTrue(w.needsPage { $0 != "e" })
        XCTAssertFalse(w.needsPage { _ in true })
        var last = w
        last.index = w.items.count - 1
        XCTAssertFalse(last.needsPage { _ in true })
        last.more = true
        XCTAssertTrue(last.needsPage { _ in true })
    }

    func testWindowDecodesWhatThePageSends() throws {
        let json = #"{"rev":4,"index":1,"repeat":"all","items":[{"id":"x","qi":7},{"id":"y","qi":8,"title":"T","external":true}]}"#
        let w = try JSONDecoder().decode(PlayWindow.self, from: Data(json.utf8))
        XCTAssertEqual(w.current, QueueItem(id: "y", qi: 8, title: "T", external: true))
        XCTAssertEqual(w.repeatMode, .all)
    }

    func testEqualizerIsClamped() {
        let e = EqualizerSettings(on: true, gains: [40, -40, .nan], preamp: 99).clamped
        XCTAssertEqual(e.gains, [12, -12, 0, 0, 0, 0, 0, 0, 0, 0])
        XCTAssertEqual(e.preamp, 6)
    }

    func testFetchNeverReachesTheOwnNetwork() {
        let blocked = ["http://example.com/", "https://localhost/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/",
                       "https://192.168.1.1/", "https://10.0.0.2/", "https://172.20.0.1/", "https://100.100.2.3/", "https://169.254.169.254/",
                       "https://pc.tail1234.ts.net/", "https://imac.local/", "https://router/", "https://[::1]/", "https://[fd00::1]/",
                       "https://[fe80::1]/", "https://[::ffff:10.0.0.1]/", "https://[::ffff:a00:1]/", "https://user:x@example.com/",
                       "https://example.com:8443/", "file:///etc/passwd", "https://0177.0.0.1/", "https://localhost./"]
        for text in blocked { XCTAssertFalse(URL(string: text).map(FetchGuard.allows) ?? false, text) }
        for text in ["https://es.wikipedia.org/wiki/Cumbia", "https://musicbrainz.org/ws/2/artist?query=x&fmt=json", "https://8.8.8.8/", "https://[2606:4700::1111]/"] {
            XCTAssertTrue(FetchGuard.allows(URL(string: text)!), text)
        }
    }

    func testFetchRefusesNamesThatResolveToTheOwnNetwork() {
        XCTAssertTrue(FetchGuard.allows(resolvedAddresses: ["93.184.216.34", "2606:4700::1111"]))
        for bad in [["192.168.1.1"], ["93.184.216.34", "10.0.0.2"], ["::1"], ["fd00::1"], ["169.254.169.254"], []] {
            XCTAssertFalse(FetchGuard.allows(resolvedAddresses: bad), "\(bad)")
        }
    }

    func testFetchOnlyReadsText() {
        for type in ["text/html; charset=utf-8", "application/json", "application/ld+json"] { XCTAssertTrue(FetchGuard.allows(contentType: type)) }
        for type in ["image/png", "application/octet-stream", "audio/mpeg", ""] { XCTAssertFalse(FetchGuard.allows(contentType: type)) }
    }

    func testOnlyTheHomePageIsTrusted() {
        let home = URL(string: "https://isymusic.vercel.app/ISyMusic/index.html")!
        XCTAssertTrue(PageGate.trusts(mainFrame: true, scheme: "https", host: "isymusic.vercel.app", port: 0, page: home))
        XCTAssertFalse(PageGate.trusts(mainFrame: false, scheme: "https", host: "isymusic.vercel.app", port: 0, page: home))
        XCTAssertFalse(PageGate.trusts(mainFrame: true, scheme: "https", host: "www.youtube.com", port: 0, page: home))
        for page in ["https://dannybaanks.github.io/ISyMusic/", "https://isymusic.vercel.app/otro/", "https://isymusic.vercel.app/ISyMusicX/", "https://isymusic.vercel.app/ISyMusic/../otro/",
                     "http://isymusic.vercel.app/ISyMusic/", "https://isymusic.vercel.app.evil.com/ISyMusic/"] {
            XCTAssertFalse(PageGate.isHome(URL(string: page)), page)
        }
    }

    func testProviderAddress() throws {
        XCTAssertEqual(try ProviderAddress.normalize(" api.ejemplo.com/v1/ "), "https://api.ejemplo.com/v1")
        XCTAssertEqual(try ProviderAddress.normalize("https://x.com/v1/chat/completions"), "https://x.com/v1")
        XCTAssertEqual(try ProviderAddress.normalize("192.168.1.5:11434/v1"), "http://192.168.1.5:11434/v1")
        XCTAssertThrowsError(try ProviderAddress.normalize("http://x.com/v1")) { XCTAssertEqual($0 as? ProviderAddress.Failure, .unprotected) }
        for bad in ["", "https://u:p@x.com", "https://x.com/v1?key=1", "ftp://x.com"] { XCTAssertThrowsError(try ProviderAddress.normalize(bad), bad) }
    }

    func testChatBodyKeepsOnlyKnownFields() throws {
        let data = try XCTUnwrap(ChatRequest.body(from: ["model": "m", "messages": [["role": "user", "content": "hola"]], "api_key": "x", "stream": false]))
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(Set(sent.keys), ["model", "messages", "stream"])
        XCTAssertEqual(sent["stream"] as? Bool, true)
        XCTAssertNil(ChatRequest.body(from: ["model": "m", "messages": []]))
    }

    func testProviderErrorsNeverRepeatTheKey() {
        let body = Data(#"{"error":{"message":"Bad key sk-secreto123 given"}}"#.utf8)
        XCTAssertEqual(ChatRequest.reason(body, hiding: "sk-secreto123"), "Bad key ••• given")
        XCTAssertEqual(ChatRequest.modelIDs(Data(#"{"models":[{"name":"a"},{"id":"b"}]}"#.utf8)), ["a", "b"])
    }
}
