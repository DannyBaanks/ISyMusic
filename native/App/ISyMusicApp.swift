import AVFoundation
import SwiftUI
import WebKit

/// Shell nativo de ISyMusic (LiveContainer en AppLoader).
///
/// ISyMusic es una PWA offline-first: la biblioteca, metadatos, Discovery y chat
/// viven en web/. Este shell solo:
///  - hospeda https://dannybaanks.github.io/ISyMusic/ en un WKWebView a
///    pantalla completa (look standalone, como la PWA instalada);
///  - mantiene el almacenamiento (IndexedDB/OPFS) dentro del contenedor de la
///    app, separado de Safari;
///  - activa la sesión de audio `playback` para que iOS la trate como música
///    (respetar el silencio del dispositivo no aplica a un reproductor).
///
/// Lo que NO hace V0: reproducción en segundo plano demostrada dentro de
/// LiveProcess (marcado NOT_DEMONSTRATED hasta prueba física) y puente
/// isy-companion (el contrato music-provider.v1 ya existe en ISyWebKit; este
/// shell no lo consume todavía).
@main
struct ISyMusicApp: App {
    init() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default)
        try? session.setActive(true)
    }

    var body: some Scene {
        WindowGroup {
            ISyMusicShell()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}

/// URL de la PWA. Apunta a Pages: la app siempre corre la versión publicada,
/// igual que la PWA instalada desde Safari.
enum ISyMusicShellConfig {
    static let urlString = "https://dannybaanks.github.io/ISyMusic/"
}

private struct ISyMusicShell: View {
    var body: some View {
        ISyMusicWebViewRepresentable()
    }
}

private struct ISyMusicWebViewRepresentable: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // El reproductor de la PWA es <video>/<audio> inline, nunca fullscreen nativo.
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        let webView = WKWebView(frame: .zero, configuration: config)
        // Fondo negro mientras carga: la PWA pinta su propio ambiente visual.
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.contentInsetAdjustmentBehavior = .always
        // Gestos de la PWA (deslizar ambiente, tocar portada, menús) viven en el
        // DOM; sin gestos del sistema encima.
        webView.allowsBackForwardNavigationGestures = false

        if let url = URL(string: ISyMusicShellConfig.urlString) {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
