import UIKit
import WebKit

// Vỏ ứng dụng iPhone cho Linh_Tc: chạy giao diện web đóng gói sẵn và nhận file DWG/DXF từ ứng dụng khác.
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: s.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    let web = WebController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        if let u = options.urlContexts.first?.url { web.open(u) }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = web
        w.makeKeyAndVisible()
        window = w
    }

    func scene(_ scene: UIScene, openURLContexts c: Set<UIOpenURLContext>) {
        if let u = c.first?.url { web.open(u) }
    }
}

final class WebController: UIViewController, WKURLSchemeHandler, WKScriptMessageHandler, WKNavigationDelegate {
    private var view_: WKWebView!
    private var ready = false
    private var pending: (data: Data, name: String)?
    private var count = 0
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // Đọc file ngay khi được giao, vì quyền truy cập chỉ có trong lúc này
    func open(_ url: URL) {
        NSLog("LINHTC open %@ ready=%d", url.lastPathComponent, ready ? 1 : 0)
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        var err: NSError?
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &err) { u in
            if let d = try? Data(contentsOf: u) { pending = (d, url.lastPathComponent) }
        }
        // Bản sao iOS đặt trong Inbox không cần giữ lại
        if url.path.contains("/Inbox/") { try? FileManager.default.removeItem(at: url) }
        deliver()
    }

    private func deliver() {
        guard ready, let p = pending else { return }
        count += 1
        let arg = String(data: try! JSONSerialization.data(withJSONObject: ["linhtc://app/incoming/\(count)", p.name]), encoding: .utf8)!
        view_.evaluateJavaScript("openNative(...\(arg)); 0", completionHandler: { _, e in NSLog("LINHTC giao %@ %@", p.name, e?.localizedDescription ?? "ok") })
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0, green: 0x50 / 255, blue: 0x9e / 255, alpha: 1)
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(self, forURLScheme: "linhtc")
        c.userContentController.add(self, name: "ready")
        c.userContentController.addUserScript(WKUserScript(source: "self.NATIVE = true; self.HAS_FILE = \(pending != nil);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        view_ = WKWebView(frame: view.bounds, configuration: c)
        view_.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view_.scrollView.isScrollEnabled = false
        view_.scrollView.contentInsetAdjustmentBehavior = .never
        view_.isOpaque = false
        view_.backgroundColor = .clear
        view_.navigationDelegate = self
        view.addSubview(view_)
        view_.load(URLRequest(url: URL(string: "linhtc://app/index.html")!))
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { ready = true; deliver() }

    // iOS có thể đóng trang khi thiếu bộ nhớ: tải lại thay vì để màn hình trắng
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { ready = false; pending = nil; w.reload() }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, u.scheme != "linhtc" { if u.scheme == "https" { UIApplication.shared.open(u) }; decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }

    // Phục vụ tệp giao diện trong gói ứng dụng và bản vẽ vừa nhận
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let u = t.request.url else { return }
        var data: Data?
        if u.path.hasPrefix("/incoming/") { data = pending?.data; pending = nil }
        else { data = try? Data(contentsOf: Bundle.main.bundleURL.appendingPathComponent("web").appendingPathComponent(u.lastPathComponent)) }
        guard let d = data else { t.didFailWithError(URLError(.fileDoesNotExist)); return }
        let mime = ["html": "text/html", "js": "text/javascript", "png": "image/png", "webmanifest": "application/manifest+json"][u.pathExtension] ?? "application/octet-stream"
        t.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": mime + (mime.hasPrefix("text") ? "; charset=utf-8" : ""), "Content-Length": "\(d.count)", "Access-Control-Allow-Origin": "*"])!)
        t.didReceive(d)
        t.didFinish()
    }

    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}
