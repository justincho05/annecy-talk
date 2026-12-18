import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = TalkController()
        w.makeKeyAndVisible()
        window = w
        return true
    }
}

private final class DirectOnly: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct Version: Decodable {
    let running: String
    let changed: Bool
}

final class TalkController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private let prefs = UserDefaults.standard
    private var team: Team?
    private var probe: Task<Void, Never>?
    private var destinations = [ObjectIdentifier: URL]()
    private let web: WKWebView = {
        let cfg = WKWebViewConfiguration()
        cfg.applicationNameForUserAgent = "AnnecyMobile/1.0"
        cfg.allowsInlineMediaPlayback = true
        return WKWebView(frame: .zero, configuration: cfg)
    }()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            web.topAnchor.constraint(equalTo: guide.topAnchor),
            web.bottomAnchor.constraint(equalTo: guide.bottomAnchor)
        ])
        home()
        if let saved = remembered, !saved.insecure { connect(saved) }
    }

    private var remembered: Team? { Team(prefs.string(forKey: "origin") ?? "") }

    private func asset(_ name: String) -> Data {
        guard let url = Bundle.main.url(forResource: name, withExtension: nil),
              let data = try? Data(contentsOf: url) else { preconditionFailure("Missing bundle resource \(name)") }
        return data
    }
    private func text(_ name: String) -> String { String(decoding: asset(name), as: UTF8.self) }

    private func home(_ error: String = "") {
        probe?.cancel()
        team = nil
        let html = text("connect.html")
            .replacingOccurrences(of: "LOGO_PNG", with: asset("mobile-192.png").base64EncodedString())
            .replacingOccurrences(of: "SAVED_ORIGIN", with: remembered?.origin ?? "")
            .replacingOccurrences(of: "id=\"error\"></p>", with: "id=\"error\">\(error)</p>")
        web.loadHTMLString(html, baseURL: nil)
    }

    private func prompt(_ title: String, _ message: String, _ accept: String = "확인",
                        _ done: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { done(false); return }
        let dialog = UIAlertController(title: title, message: message, preferredStyle: .alert)
        dialog.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in done(false) })
        dialog.addAction(UIAlertAction(title: accept, style: .default) { _ in done(true) })
        present(dialog, animated: true)
    }

    private func connect(_ next: Team, confirmed: Bool = false) {
        probe?.cancel()
        if next.insecure && !confirmed {
            prompt("사내망 연결", "\(next.origin)\n암호화되지 않은 연결입니다. 신뢰하는 Wi-Fi에서만 계속하세요.", "연결") {
                if $0 { self.connect(next, confirmed: true) }
            }
            return
        }
        web.evaluateJavaScript("if(typeof message==='function')message('팀 주소 확인 중…')", completionHandler: nil)
        probe = Task { @MainActor in
            let session = URLSession(configuration: .ephemeral, delegate: DirectOnly(), delegateQueue: nil)
            defer { session.invalidateAndCancel() }
            do {
                let request = URLRequest(url: URL(string: next.origin + "/version")!,
                                         cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
                let (stream, response) = try await session.bytes(for: request)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                var data = Data()
                for try await byte in stream {
                    guard data.count < 4096 else { throw URLError(.dataLengthExceedsMaximum) }
                    data.append(byte)
                }
                let v = try JSONDecoder().decode(Version.self, from: data)
                guard v.running.range(of: "^[0-9a-f]{14}$", options: .regularExpression) != nil else {
                    throw URLError(.badServerResponse)
                }
                guard !Task.isCancelled else { return }
                team = next
                web.load(URLRequest(url: next.link))
            } catch {
                if !Task.isCancelled { home("팀 서버를 확인할 수 없습니다. 주소와 Wi-Fi, 로컬 네트워크 권한을 확인하세요.") }
            }
        }
    }


    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler decide: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decide(.cancel); return }
        if url.absoluteString == "about:blank" { decide(.allow); return }
        if url.scheme == "annecy-connect", action.sourceFrame.isMainFrame {
            decide(.cancel)
            if team == nil, url.host == "open" {
                let link = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "link" }
                guard let next = Team(link?.value ?? "") else {
                    home("HTTPS 팀 주소 또는 내부 IP의 초대 링크를 확인하세요.")
                    return
                }
                connect(next)
            } else if let team = team, url.host == "settings", team.owns(view.url) {
                prompt("팀 연결", "\(team.origin)\n주소를 변경해도 이 기기의 로그인은 유지됩니다. 공용 기기에서는 먼저 로그아웃하세요.", "주소 변경") {
                    if $0 {
                        self.prefs.removeObject(forKey: "origin")
                        self.home()
                    }
                }
            }
            return
        }
        if team?.owns(url) == true {
            if action.shouldPerformDownload { decide(.download) }
            else if action.targetFrame == nil { decide(.cancel); view.load(action.request) }
            else { decide(.allow) }
            return
        }
        decide(.cancel)
        if action.navigationType == .linkActivated, let host = url.host, ["https", "http"].contains(url.scheme ?? "") {
            prompt("Safari에서 열까요?", host, "열기") { if $0 { UIApplication.shared.open(url) } }
        }
    }

    func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler decide: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.response.url?.scheme == "about" { decide(.allow); return }
        guard team?.owns(response.response.url) == true else { decide(.cancel); return }
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")
        decide(!response.canShowMIMEType || disposition?.lowercased().hasPrefix("attachment") == true ? .download : .allow)
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        guard let team = team, team.owns(view.url) else { return }
        prefs.set(team.origin, forKey: "origin")
        let css = String(decoding: try! JSONEncoder().encode(text("mobile.css")), as: UTF8.self)
        view.evaluateJavaScript("""
        if (!window.AnnecyMobile) {
          const sheet = document.createElement('style');
          sheet.textContent = \(css);
          document.head.append(sheet);
          \(text("mobile.js"))
        }
        """, completionHandler: nil)
    }
    private func failed(_ error: Error) {
        if team != nil && (error as NSError).code != NSURLErrorCancelled && (error as NSError).domain != "WebKitErrorDomain" {
            home("팀 연결이 끊겼습니다. 네트워크와 주소를 확인하세요.")
        }
    }
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
        if let team = team { web.load(URLRequest(url: URL(string: team.origin)!)) } else { home() }
    }
    func webView(_ view: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) {
        prompt("Annecy Talk", message, "확인", done)
    }
    func webView(_ view: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler done: @escaping () -> Void) {
        notice(message, done)
    }
    private func notice(_ message: String, _ done: @escaping () -> Void = {}) {
        guard presentedViewController == nil else { done(); return }
        let alert = UIAlertController(title: "Annecy Talk", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "확인", style: .default) { _ in done() })
        present(alert, animated: true)
    }
    func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func webView(_ view: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void) {
        decisionHandler(team?.owns(request.url) == true ? .allow : .cancel)
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let name = (suggestedFilename as NSString).lastPathComponent
        guard team?.owns(response.url) == true, !["", ".", "..", "/"].contains(name),
              (response as? HTTPURLResponse)?.statusCode == 200 else { completionHandler(nil); return }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
            let file = dir.appendingPathComponent(name)
            destinations[ObjectIdentifier(download)] = file
            completionHandler(file)
        } catch { completionHandler(nil) }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = destinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = web
        share.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1)
        share.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        present(share, animated: true)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = destinations.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        notice("파일을 저장하지 못했습니다. 다시 시도하세요.")
    }
}
