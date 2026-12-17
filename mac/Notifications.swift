import AppKit
import UserNotifications

/// Keep the same path for a real message and the user-initiated settings check.
final class TalkNotifications: NSObject, UNUserNotificationCenterDelegate, NSSoundDelegate {
    private let center = UNUserNotificationCenter.current()
    private let diagnostic = CommandLine.arguments.contains("--check-notification")
    private var sound: NSSound?
    private var soundDone: ((Bool) -> Void)?

    override init() {
        super.init()
        center.delegate = self
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void) {
        DispatchQueue.main.async {
            NSApp.activate(ignoringOtherApps: true)
            NSApp.windows.first?.makeKeyAndOrderFront(nil)
            completionHandler()
        }
    }
    func play(_ done: @escaping (Bool) -> Void) {
        guard sound == nil, let tone = NSSound(named: "Glass") else { done(false); return }
        sound = tone
        soundDone = done
        tone.delegate = self
        if !tone.play() { self.sound(tone, didFinishPlaying: false); return }
        DispatchQueue.main.asyncAfter(deadline: .now()+4) { [weak self, weak tone] in
            guard let self, let tone, self.sound === tone else { return }
            self.sound(tone, didFinishPlaying: false)
        }
    }
    func sound(_ sound: NSSound, didFinishPlaying success: Bool) {
        let callback = soundDone
        self.sound = nil
        self.soundDone = nil
        callback?(success)
    }
    func send(_ text: String, audible: Bool, test: Bool = false, completion: @escaping (String) -> Void) {
        let finish: (String) -> Void = { result in DispatchQueue.main.async { completion(result) } }
        center.requestAuthorization(options: [.alert, .sound]) { allowed, error in
            guard allowed else {
                self.center.getNotificationSettings { settings in
                    finish(settings.authorizationStatus == .denied ? "denied" : "unavailable")
                }
                return
            }
            guard error == nil else { finish("unavailable"); return }
            let content = UNMutableNotificationContent()
            content.title = "Annecy Talk"
            content.body = String(text.prefix(200))
            if audible { content.sound = .default }
            let id = UUID().uuidString
            self.center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) { error in
                if error != nil { finish("unavailable"); return }
                if !test { finish("accepted"); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
                    self.center.getDeliveredNotifications { delivered in
                        finish(delivered.contains(where: { $0.request.identifier == id }) ? "delivered" : "accepted")
                    }
                }
            }
        }
    }
    func check(_ audible: Bool, completion: @escaping (String, Bool) -> Void) {
        // Play the test tone only once, independently of banner delivery.
        if diagnostic { center.getNotificationSettings { settings in
            NSLog("notice initial status=%ld alert=%ld sound=%ld", settings.authorizationStatus.rawValue, settings.alertSetting.rawValue, settings.soundSetting.rawValue)
        } }
        let test: (Bool) -> Void = { played in
            if self.diagnostic { NSLog("notice soundFinished=%@", String(played)) }
            self.send("Annecy Talk · 알림 테스트", audible: false, test: true) { result in
                completion(result, played)
            }
        }
        if audible { play(test) } else { test(false) }
    }
}
