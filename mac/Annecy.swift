import AppKit
import ServiceManagement
import WebKit
import UserNotifications
import CoreImage

final class TalkApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private var window: NSWindow!
    private var view: WKWebView!
    private var server: Process?
    private var readyPipe: Pipe?
    private var origin: URL?
    private let share = WindowShare()
    private var capture: Process?
    private var downloads = Set<WKDownload>()
    private var quitting = false
    private lazy var notifications = TalkNotifications()

    func applicationDidFinishLaunching(_ note: Notification) {
        if CommandLine.arguments.contains("--check-login-item") {
            let before = SMAppService.mainApp.status
            print("before", LoginItem.label)
            if before == .notRegistered || before == .notFound {
                do {
                    let service=SMAppService.mainApp
                    try service.register()
                    print("registered",LoginItem.label, service.status.rawValue)
                    try service.unregister()
                } catch { print("login item",error as NSError) }
            }
            let after = SMAppService.mainApp.status
            let disabled: [SMAppService.Status] = [.notRegistered, .notFound]
            print("restored",LoginItem.label, after == before || (disabled.contains(before) && after == .notRegistered))
            NSApp.terminate(nil)
            return
        }
        if CommandLine.arguments.contains("--check-notification") {
            DispatchQueue.main.asyncAfter(deadline: .now()+40.0) {
                NSLog("notice verification timed out")
                NSApp.terminate(nil)
            }
            notifications.check(true) { state, played in
                print("macOS notification=\(state) soundFinished=\(played)")
                NSApp.terminate(nil)
            }
            return
        }
        setupMenu()
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let rect = NSRect(x: 0, y: 0, width: min(1320, screen.width - 16), height: min(890, screen.height - 44))
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Annecy Talk"
        window.minSize = NSSize(width: 810, height: 580)
        window.center()
        window.setFrameAutosaveName("AnnecyTalkWindow")
        window.isReleasedWhenClosed = false
        window.delegate = self
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "notify")
        config.userContentController.add(self, name: "locale")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "testNotice")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "capture")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "phoneQR")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "startup")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "windowShare")
        config.websiteDataStore = .default()
        view = WKWebView(frame: rect, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        window.contentView = view
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        launchServer()
    }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
    private var menuLabels = [String: String]()
    private func title(_ key: String) -> String { menuLabels[key] ?? key }
    func setupMenu(_ labels: [String: String] = [:]) {
        menuLabels = labels
        let bar = NSMenu()
        let appItem = bar.addItem(withTitle: "Annecy Talk", action: nil, keyEquivalent: "")
        let app = NSMenu()
        app.addItem(withTitle: title("Annecy Talk 정보"), action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: title("Annecy Talk 가리기"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: title("Annecy Talk 종료"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = app
        let editItem = bar.addItem(withTitle: title("편집"), action: nil, keyEquivalent: "")
        let edit = NSMenu(title: title("편집"))
        for (label, selector, key) in [("실행 취소","undo:","z"),("실행 복귀","redo:","Z"),("오려두기","cut:","x"),("복사","copy:","c"),("붙여넣기","paste:","v"),("모두 선택","selectAll:","a")] {
            edit.addItem(withTitle: title(label), action: Selector(selector), keyEquivalent: key)
        }
        editItem.submenu = edit
        let winItem = bar.addItem(withTitle: title("윈도우"), action: nil, keyEquivalent: "")
        let win = NSMenu(title: title("윈도우"))
        win.addItem(withTitle: title("최소화"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: title("닫기"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        win.addItem(withTitle: title("새로 고침"), action: #selector(reloadPage), keyEquivalent: "r").target = self
        winItem.submenu = win
        NSApp.windowsMenu = win
        NSApp.mainMenu = bar
    }
    @objc func reloadPage() {
        if server?.isRunning == true { view.reload() } else { launchServer() }
    }
    func launchServer() {
        guard let base = Bundle.main.resourceURL else { return }
        let process = Process()
        process.executableURL = base.appendingPathComponent("node")
        process.arguments = ["--disable-warning=ExperimentalWarning", base.appendingPathComponent("v30/app/server.mjs").path]
        process.currentDirectoryURL = base
        var env = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin", "ANNECY_PARENT": String(ProcessInfo.processInfo.processIdentifier)]
        if let tmp = ProcessInfo.processInfo.environment["TMPDIR"] { env["TMPDIR"] = tmp }
        if let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            env["ANNECY_LOCAL_AI"] = support.appendingPathComponent("Annecy Talk/local-ai").path
        }
        process.environment = env
        let pipe = Pipe()
        process.standardOutput = pipe
        readyPipe = pipe
        server = process
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self, !self.quitting, self.server === proc else { return }
                self.error("메신저를 시작할 수 없습니다. 다른 Annecy Talk 창이 실행 중이라면 종료한 다음 ⌘R로 다시 시도하세요.")
            }
        }
        do {
            try process.run()
            DispatchQueue.global().async {
                let data = pipe.fileHandleForReading.availableData
                guard let str = String(data:data, encoding:.utf8), let url = URL(string:str.trimmingCharacters(in:.whitespacesAndNewlines)), url.host == "127.0.0.1", url.scheme == "http" else { return }
                DispatchQueue.main.async {
                    self.origin = url
                    self.view.load(URLRequest(url:url))
                }
            }
        } catch { self.error(error.localizedDescription) }
    }
    func error(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "Annecy Talk"
        alert.informativeText = text
        alert.beginSheetModal(for: window)
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        return true
    }
    func applicationWillTerminate(_ note: Notification) {
        quitting = true
        share.end()
        if capture?.isRunning == true { capture?.terminate() }
        if server?.isRunning == true { server?.terminate();server?.waitUntilExit() }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        guard let url = action.request.url else { decisionHandler(.cancel);return }
        if action.shouldPerformDownload && url.scheme == "blob" && action.sourceFrame.securityOrigin.host == "127.0.0.1" && action.sourceFrame.securityOrigin.port == origin?.port {
            decisionHandler(.download)
        } else if url.scheme == "http" && url.host == "127.0.0.1" && url.port == origin?.port && action.targetFrame != nil {
            decisionHandler(action.shouldPerformDownload ? .download : .allow)
        } else {
            if action.navigationType == .linkActivated && ["https","http"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy)->Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { downloads.insert(download);download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { downloads.insert(download);download.delegate = self }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: title("확인"))
        alert.addButton(withTitle: title("취소"))
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?)->Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?)->Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in
            if result == .OK, let url = panel.url {
                let staging = url.deletingLastPathComponent().appendingPathComponent(".annecy-" + UUID().uuidString)
                self.destinations[download] = (staging,url)
                completionHandler(staging)
            } else { self.downloads.remove(download);completionHandler(nil) }
        }
    }
    private var destinations = [WKDownload: (URL,URL)]()
    func downloadDidFinish(_ download: WKDownload) {
        downloads.remove(download)
        guard let (tmp,target) = destinations.removeValue(forKey:download) else { return }
        do {
            let fm = FileManager.default
            if fm.fileExists(atPath:target.path) { _ = try fm.replaceItemAt(target, withItemAt:tmp) }
            else { try fm.moveItem(at:tmp,to:target) }
            NSWorkspace.shared.activateFileViewerSelecting([target])
        } catch { self.error(error.localizedDescription) }
    }
    func download(_ download: WKDownload, didFailWithError err: Error, resumeData: Data?) {
        downloads.remove(download)
        if let (tmp,_) = destinations.removeValue(forKey:download) { try? FileManager.default.removeItem(at:tmp) }
        if (err as NSError).code != NSURLErrorCancelled { error(err.localizedDescription) }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        if message.name == "testNotice" {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
                message.frameInfo.securityOrigin.port == origin?.port, NSApp.isActive, window.isKeyWindow,
                let audible = message.body as? Bool else { replyHandler(nil, "Unavailable"); return }
            notifications.check(audible) { status, played in
                replyHandler(["status": status, "played": played], nil)
            }
            return
        }
        if message.name == "windowShare" {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
                  message.frameInfo.securityOrigin.port == origin?.port, let op = message.body as? String else {
                replyHandler(nil, "Unavailable"); return
            }
            share.handle(op,window:window,labels:menuLabels,reply:replyHandler)
            return
        }
        if message.name == "startup" {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
                  message.frameInfo.securityOrigin.port == origin?.port else { replyHandler(nil, "Unavailable"); return }
            if (message.body as? String) == "status" {replyHandler(LoginItem.label,nil);return}
            guard NSApp.isActive, window.isKeyWindow, let enabled = message.body as? Bool else {
                replyHandler(nil,"Unavailable");return
            }
            do {
                try LoginItem.set(enabled)
                replyHandler(LoginItem.label,nil)
            } catch {replyHandler(nil,error.localizedDescription)}
            return
        }
        if message.name == "phoneQR" {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
                  message.frameInfo.securityOrigin.port == origin?.port,
                  let text = message.body as? String, text.utf8.count < 180,
                  let url = URL(string: text), url.scheme == "http", url.port == origin?.port,
                  url.fragment?.hasPrefix("phone=") == true,
                  let filter = CIFilter(name: "CIQRCodeGenerator") else {
                replyHandler(nil, "연결 정보를 확인해 주세요.")
                return
            }
            filter.setValue(Data(text.utf8), forKey: "inputMessage")
            filter.setValue("M", forKey: "inputCorrectionLevel")
            guard let image = filter.outputImage else {
                replyHandler(nil, "QR 코드를 만들 수 없습니다.")
                return
            }
            let padded = image.composited(over: CIImage(color: .white).cropped(to: image.extent.insetBy(dx: -4, dy: -4)))
            let qr = padded.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
            guard let cg = CIContext().createCGImage(qr, from: qr.extent),
                  let bytes = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]) else {
                replyHandler(nil, "QR 코드를 표시할 수 없습니다.")
                return
            }
            replyHandler("data:image/png;base64," + bytes.base64EncodedString(), nil)
            return
        }
        guard message.name == "capture", message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
              message.frameInfo.securityOrigin.port == origin?.port, NSApp.isActive, window.isKeyWindow,
              let kind = message.body as? String, ["image", "video"].contains(kind), capture == nil else {
            replyHandler(nil, "캡처 창이 열려 있는지 확인해 주세요.")
            return
        }
        let recording = kind == "video"
        let output = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(recording ? "mov" : "png")
        let process = Process()
        process.executableURL = URL(fileURLWithPath:"/usr/sbin/screencapture")
        process.arguments = recording ? ["-i", "-v", "-V30", "-Jvideo", output.path] : ["-i", "-s", output.path]
        capture = process
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                defer {
                    self?.capture = nil
                    try? FileManager.default.removeItem(at: output)
                }
                guard let size = try? output.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0 else {
                    replyHandler(nil, "캡처가 취소되었거나 화면 기록 권한이 없습니다.")
                    return
                }
                guard size <= 30 * 1024 * 1024, let data = try? Data(contentsOf: output) else {
                    replyHandler(nil, "30MB 이하가 되도록 더 작은 영역을 선택해 주세요.")
                    return
                }
                replyHandler(data.base64EncodedString(), nil)
            }
        }
        do { try process.run() } catch { capture = nil;replyHandler(nil, error.localizedDescription) }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "locale", message.frameInfo.isMainFrame,
           message.frameInfo.securityOrigin.host == "127.0.0.1",
           message.frameInfo.securityOrigin.port == origin?.port,
           let code = message.body as? String,
           code.range(of: #"^([a-z]{2}|zh-CN|zh-TW)$"#, options: .regularExpression) != nil,
           let url = Bundle.main.url(forResource: code, withExtension: "json", subdirectory: "v30/app/public/locales"),
           let data = try? Data(contentsOf: url),
           let labels = try? JSONDecoder().decode([String: String].self, from: data) {
            setupMenu(labels)
            return
        }
        guard message.name == "notify", message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == "127.0.0.1", message.frameInfo.securityOrigin.port == origin?.port,
              let data = message.body as? [String:Any], let body = data["text"] as? String else {return}
        if NSApp.isActive && window.isKeyWindow {return}
        NSApp.dockTile.badgeLabel = "•"
        notifications.send(body, audible: data["sound"] as? Bool == true) { _ in }
    }
    func windowDidBecomeKey(_ notification: Notification) { NSApp.dockTile.badgeLabel = nil }
}
@main
enum Main {
    static func main() {
        let app = NSApplication.shared
        let delegate = TalkApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
