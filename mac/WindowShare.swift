import AppKit
import ServiceManagement

enum LoginItem {
    static var label: String {
        switch SMAppService.mainApp.status {
        case .enabled: return "Mac 자동 실행 켜짐"
        case .requiresApproval: return "시스템 설정에서 로그인 항목 허용 필요"
        case .notRegistered: return "Mac 자동 실행 꺼짐"
        case .notFound: return "Mac 자동 실행 미등록"
        @unknown default: return "Mac 자동 실행 상태 확인 필요"
        }
    }
    static func set(_ enabled: Bool) throws {
        let service = SMAppService.mainApp
        if enabled {
            if service.status == .notRegistered || service.status == .notFound { try service.register() }
            if service.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
        } else if service.status == .enabled || service.status == .requiresApproval {
            try service.unregister()
        }
    }
}

// A web page can request the picker but cannot provide a window ID or bypass
// the system permission. Only this process holds the selected ID and owner.
final class WindowShare {
    struct Target {
        let id: CGWindowID
        let pid: pid_t
        let name: String
        static func read(_ row: [String:Any]) -> Target? {
            guard let id = row[kCGWindowNumber as String] as? UInt32,
                  let pid = row[kCGWindowOwnerPID as String] as? Int32,
                  let app = row[kCGWindowOwnerName as String] as? String,
                  row[kCGWindowLayer as String] as? Int == 0,
                  let bounds = row[kCGWindowBounds as String] as? [String:Any],
                  (bounds["Width"] as? Double ?? 0) > 140,
                  (bounds["Height"] as? Double ?? 0) > 80,
                  row[kCGWindowSharingState as String] as? Int != 0 else { return nil }
            let name = row[kCGWindowName as String] as? String ?? ""
            return Target(id:id, pid:pid, name:app + "  ·  " + (name.isEmpty ? "창 \(id)" : String(name.prefix(60))))
        }
        func frame() -> Data? {
            guard let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow],id) as? [[String:Any]],
                  let row = rows.first, let current = Target.read(row), current.pid == pid,
                  current.id == id, row[kCGWindowIsOnscreen as String] as? Bool == true,
                  let image = CGWindowListCreateImage(.null,.optionIncludingWindow,id,[.boundsIgnoreFraming,.nominalResolution]) else { return nil }
            let scale = min(1.0, 1600.0 / Double(image.width), 1100.0 / Double(image.height))
            let w = Int(Double(image.width)*scale), h = Int(Double(image.height)*scale)
            guard let ctx = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else {return nil}
            ctx.interpolationQuality = .medium
            ctx.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
            guard let output = ctx.makeImage() else {return nil}
            return NSBitmapImageRep(cgImage:output).representation(using:.jpeg,properties:[.compressionFactor:0.72])
        }
    }
    private var selected: Target?
    private var activeUntil = Date.distantPast
    private var choosing = false
    func end() { selected = nil; activeUntil = .distantPast }
    func handle(_ op: String, window: NSWindow, labels: [String: String] = [:], reply: @escaping (Any?,String?)->Void) {
        func localized(_ key: String) -> String { labels[key] ?? key }
        if op == "stop" {end();reply("",nil);return}
        if op == "read" {
            guard Date() < activeUntil, let target = selected, window.isVisible, !window.isMiniaturized,
                  let bytes = target.frame(), bytes.count <= 2000000 else {
                end(); reply(nil,localized("공유 창을 더 이상 볼 수 없습니다."));return
            }
            activeUntil = Date().addingTimeInterval(10)
            reply(bytes.base64EncodedString(),nil);return
        }
        guard op == "choose", !choosing, NSApp.isActive, window.isKeyWindow else {reply(nil,localized("창을 선택할 수 없습니다."));return}
        end()
        guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else {reply("browser",nil);return}
        let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
        let targets = rows.compactMap(Target.read).filter { $0.pid != ProcessInfo.processInfo.processIdentifier }
        if targets.isEmpty {reply("browser",nil);return}
        let picker = NSPopUpButton(frame:NSRect(x:0,y:0,width:355,height:30),pullsDown:false)
        picker.addItem(withTitle:localized("공유할 창을 선택하세요"))
        for (i,target) in targets.enumerated() {picker.addItem(withTitle:"\(i+1). \(target.name)")}
        let alert = NSAlert()
        alert.messageText = localized("한 개의 창 공유")
        alert.informativeText = localized("선택한 창의 내용이 대화방에 실시간으로 전송됩니다. 창을 닫거나 최소화하면 공유가 끝납니다. 소리는 공유되지 않습니다.")
        alert.accessoryView = picker
        alert.addButton(withTitle:localized("선택한 창 공유"))
        alert.addButton(withTitle:localized("취소"))
        alert.addButton(withTitle:localized("브라우저로 선택"))
        choosing = true
        alert.beginSheetModal(for:window) { [weak self] result in
            self?.choosing = false
            if result == .alertThirdButtonReturn {reply("browser",nil);return}
            let at = picker.indexOfSelectedItem-1
            guard result == .alertFirstButtonReturn, targets.indices.contains(at) else {reply("",nil);return}
            self?.selected = targets[at]
            self?.activeUntil = Date().addingTimeInterval(10)
            reply("chosen",nil)
        }
    }
}

