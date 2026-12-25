import AVFoundation
import ISyMusicCore
import SwiftUI
import WebKit

/// Shell nativo de ISyMusic (LiveContainer en AppLoader).
///
/// La biblioteca, los visuales y la interfaz viven en web/ y se actualizan solos desde Pages. Este lado
/// pone lo que una página no puede: el audio con ecualizador en segundo plano (AudioEngine), la vibración
/// (KickHaptics), las claves en el llavero y la conexión con otros modelos (ModelClient) y leer páginas
/// para el chat (PageFetcher). Todo pasa por Bridge.
@main
struct ISyMusicApp: App {
    var body: some Scene {
        WindowGroup {
            WebShell()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}

private struct WebShell: UIViewRepresentable {
    func makeCoordinator() -> ShellController { ShellController() }
    func makeUIView(context: Context) -> UIView { context.coordinator.container }
    func updateUIView(_ view: UIView, context: Context) {}
}

@MainActor
final class ShellController: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let container = UIView()
    private let bridge = Bridge()
    private var web: WKWebView!
    private var offline = false
    private var bound = Bundle.main.object(forInfoDictionaryKey: "WKAppBoundDomains") != nil
    private var downloads: [ObjectIdentifier: URL] = [:]

    override init() {
        super.init()
        container.backgroundColor = .black
        build()
    }

    private func build() {
        web?.removeFromSuperview()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // Con dominio declarado iOS permite el Service Worker: la app abre sin internet, como la PWA.
        config.limitsNavigationsToAppBoundDomains = bound
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: Bridge.name)

        let view = WKWebView(frame: container.bounds, configuration: config)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.isOpaque = false
        view.backgroundColor = .black
        // La página ya deja libres la hora y la barra de abajo (viewport-fit=cover). Si iOS también lo hace,
        // el margen entra dos veces y la pantalla no llega hasta abajo.
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsBackForwardNavigationGestures = false
        view.navigationDelegate = self
        view.uiDelegate = self
        container.addSubview(view)
        web = view
        bridge.web = view
        offline = false
        view.load(URLRequest(url: PageGate.home))
    }

    // MARK: - Navegación

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload { return .download }
        guard action.targetFrame?.isMainFrame ?? true else { return .allow } // iframes: YouTube y las tarjetas
        if PageGate.isHome(url) || url.absoluteString == "about:blank" { return .allow }
        if ["https", "http", "mailto"].contains(url.scheme ?? ""), action.navigationType == .linkActivated { await UIApplication.shared.open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { bridge.pageReloaded() }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        if bound, (error as NSError).domain != NSURLErrorDomain {
            // Dentro de otro contenedor iOS puede no ver el dominio declarado: se abre sin esa protección extra.
            bound = false
            return build()
        }
        if !offline {
            offline = true
            webView.load(URLRequest(url: PageGate.home, cachePolicy: .returnCacheDataElseLoad))
            return
        }
        let retry = UIAlertController(title: "Sin conexión", message: "ISyMusic necesita internet la primera vez que abre.", preferredStyle: .alert)
        retry.addAction(UIAlertAction(title: "Reintentar", style: .default) { [weak self] _ in self?.build() })
        Bridge.topController()?.present(retry, animated: true)
    }

    /// iOS puede cerrar la página para liberar memoria. La música nativa sigue; la página se vuelve a abrir.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["https", "http"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        return nil
    }

    // MARK: - Avisos de la página (crear lista, confirmar, borrar…)

    private func ask(_ message: String, field: String? = nil, cancel: Bool, _ done: @escaping (Bool, String?) -> Void) {
        guard let top = Bridge.topController() else { return done(false, nil) }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if let field { alert.addTextField { $0.text = field } }
        if cancel { alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in done(false, nil) }) }
        alert.addAction(UIAlertAction(title: "Aceptar", style: .default) { [weak alert] _ in done(true, alert?.textFields?.first?.text) })
        top.present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, cancel: false) { _, _ in completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, cancel: true) { ok, _ in completionHandler(ok) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        ask(prompt, field: defaultText ?? "", cancel: true) { ok, text in completionHandler(ok ? text ?? "" : nil) }
    }

    /// La cámara solo se usa para leer el QR de la computadora, y solo desde ISyMusic.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(type == .camera && frame.isMainFrame && origin.host == PageGate.home.host ? .grant : .deny)
    }

    // MARK: - Exportar la copia de seguridad

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
        downloads[ObjectIdentifier(download)] = url
        return url
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: ObjectIdentifier(download)), let top = Bridge.topController() else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = container
        top.present(share, animated: true)
    }
}
