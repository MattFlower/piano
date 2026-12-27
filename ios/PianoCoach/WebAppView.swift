import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Full-screen web view running the Piano Coach web app.
struct WebAppView: UIViewRepresentable {
    func makeCoordinator() -> WebAppCoordinator { WebAppCoordinator() }

    func makeUIView(context: Context) -> WKWebView {
        context.coordinator.makeWebView()
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

final class WebAppCoordinator: NSObject, WKScriptMessageHandlerWithReply, WKUIDelegate, WKNavigationDelegate {
    static let scheme = "pianocoach"
    private let midi = MIDIBridge()
    private let storage = StorageBridge()
    private weak var webView: WKWebView?

    func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: Self.scheme)
        config.mediaTypesRequiringUserActionForPlayback = [] // metronome click without a tap first

        let content = config.userContentController
        content.addScriptMessageHandler(self, contentWorld: .page, name: "native")
        if let url = Bundle.main.url(forResource: "WebMIDIShim", withExtension: "js"),
           let source = try? String(contentsOf: url, encoding: .utf8) {
            content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        #if DEBUG
        webView.isInspectable = true // Safari › Develop menu on the Mac
        #endif
        self.webView = webView

        midi.onReceive = { [weak self] portId, messages in self?.deliver(portId: portId, messages: messages) }
        midi.onPortsChanged = { [weak self] in self?.pushPorts() }

        webView.load(URLRequest(url: startURL()))
        return webView
    }

    /// The bundled app, unless Local.xcconfig points DEV_SERVER_URL at the Mac's Vite server.
    private func startURL() -> URL {
        if let dev = Bundle.main.object(forInfoDictionaryKey: "PCDevServerURL") as? String,
           !dev.isEmpty, let url = URL(string: dev) {
            return url
        }
        return URL(string: "\(Self.scheme)://app/index.html")!
    }

    // MARK: Page → native

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any], let kind = body["kind"] as? String else {
            replyHandler(nil, "Bad message")
            return
        }
        do {
            switch kind {
            case "midi.now":
                replyHandler(MIDIBridge.nowMs(), nil)
            case "midi.ports":
                replyHandler(portsDictionary(), nil)
            case "midi.send":
                let bytes = (body["data"] as? [NSNumber] ?? []).map { $0.uint8Value }
                midi.send(portId: body["port"] as? String ?? "", bytes: bytes, atHostMs: (body["at"] as? NSNumber)?.doubleValue ?? 0)
                replyHandler(nil, nil)
            case "store.list":
                replyHandler(try storage.listTakes(), nil)
            case "store.put":
                guard let take = body["take"] as? [String: Any] else { throw BridgeError("Missing take") }
                try storage.putTake(take)
                replyHandler(true, nil)
            case "store.delete":
                try storage.deleteTake(body["id"] as? String ?? "")
                replyHandler(true, nil)
            case "data.get":
                replyHandler(try storage.getData(body["key"] as? String ?? "") ?? NSNull(), nil)
            case "data.put":
                guard let value = body["value"] else { throw BridgeError("Missing value") }
                try storage.putData(body["key"] as? String ?? "", value)
                replyHandler(true, nil)
            case "export.save":
                let name = try storage.saveExport(name: body["name"] as? String ?? "export", base64: body["base64"] as? String ?? "")
                replyHandler(name, nil)
            default:
                replyHandler(nil, "Unknown message: \(kind)")
            }
        } catch {
            replyHandler(nil, error.localizedDescription)
        }
    }

    struct BridgeError: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }

    // MARK: Native → page

    private func portsDictionary() -> [String: Any] {
        ["inputs": midi.inputs.map(\.dictionary), "outputs": midi.outputs.map(\.dictionary)]
    }

    private func pushPorts() {
        guard let json = jsonString(portsDictionary()) else { return }
        webView?.evaluateJavaScript("window.__nativeMidi && window.__nativeMidi.ports(\(json))")
    }

    private func deliver(portId: String, messages: [[Double]]) {
        guard let id = jsonString(portId), let list = jsonString(messages) else { return }
        webView?.evaluateJavaScript("window.__nativeMidi && window.__nativeMidi.receive(\(id), \(list))")
    }

    private func jsonString(_ value: Any) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // MARK: alert() / confirm()

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, from: webView, fallback: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, from: webView) { completionHandler(false) }
    }

    private func present(_ alert: UIAlertController, from view: UIView, fallback: @escaping () -> Void) {
        guard var top = view.window?.rootViewController else { return fallback() }
        while let next = top.presentedViewController { top = next }
        top.present(alert, animated: true)
    }

    // MARK: Loading

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        #if DEBUG
        // Development hook: run a script in the page and print its result, e.g.
        //   SIMCTL_CHILD_PC_EVAL_JS='return 1 + 1' xcrun simctl launch --console-pty booted <bundle id>
        if let script = ProcessInfo.processInfo.environment["PC_EVAL_JS"], !script.isEmpty {
            webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let value): print("PC_EVAL_RESULT: \(value)")
                case .failure(let error): print("PC_EVAL_ERROR: \(error)")
                }
            }
        }
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let message = error.localizedDescription.replacingOccurrences(of: "<", with: "&lt;")
        webView.loadHTMLString(
            "<meta name=viewport content='width=device-width'><body style='font:17px -apple-system;padding:2em'>"
                + "<h2>Couldn't load Piano Coach</h2><p>\(message)</p><p>If DEV_SERVER_URL is set, is <code>npm run dev</code> running on the Mac?</p>",
            baseURL: nil)
    }
}

/// Serves the web app bundled in the app (WebApp/) at pianocoach://app/…
/// A custom scheme gives the page a real origin, so ES modules load normally.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL!.appendingPathComponent("WebApp", isDirectory: true)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL

        guard file.path.hasPrefix(root.standardizedFileURL.path), let data = try? Data(contentsOf: file) else {
            let body = Data("Not found: \(path)".utf8)
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1",
                                            headerFields: ["Content-Type": "text/plain"])!)
            task.didReceive(body)
            task.didFinish()
            return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let headers = ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-cache"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
