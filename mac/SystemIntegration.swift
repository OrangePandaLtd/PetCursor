import AppKit
import Carbon
import IOKit.ps
import ServiceManagement

final class PauseShortcut {
    private static let signature: OSType = 0x50455443 // PETC
    private var hotkey: EventHotKeyRef?
    private var handler: EventHandlerRef?
    var action: (() -> Void)?

    var isRegistered: Bool { hotkey != nil }

    @discardableResult
    func register() -> OSStatus {
        guard !isRegistered else { return noErr }
        var event = EventTypeSpec(eventClass: OSType(kEventClassKeyboard),
                                  eventKind: UInt32(kEventHotKeyPressed))
        let install = InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
            guard let event, let context else { return OSStatus(eventNotHandledErr) }
            var identifier = EventHotKeyID()
            let status = GetEventParameter(event, EventParamName(kEventParamDirectObject),
                                           EventParamType(typeEventHotKeyID), nil,
                                           MemoryLayout<EventHotKeyID>.size, nil, &identifier)
            guard status == noErr, identifier.signature == PauseShortcut.signature,
                  identifier.id == 1 else { return OSStatus(eventNotHandledErr) }
            Unmanaged<PauseShortcut>.fromOpaque(context).takeUnretainedValue().action?()
            return noErr
        }, 1, &event, Unmanaged.passUnretained(self).toOpaque(), &handler)
        guard install == noErr else { return install }
        let identifier = EventHotKeyID(signature: Self.signature, id: 1)
        let status = RegisterEventHotKey(UInt32(kVK_ANSI_P), UInt32(controlKey | optionKey | cmdKey),
                                         identifier, GetApplicationEventTarget(), 0, &hotkey)
        if status != noErr { unregister() }
        return status
    }

    func unregister() {
        if let hotkey { UnregisterEventHotKey(hotkey) }
        if let handler { RemoveEventHandler(handler) }
        hotkey = nil
        handler = nil
    }

    deinit { unregister() }
}

// Compare only the session's aggregate count. No key event, key code or
// text enters the app. Sampling rides on the overlay tick (10–120 Hz).
struct TypingActivity {
    private var previous: UInt32?
    private var lastReaction = -Double.infinity

    mutating func sample(now: TimeInterval, count: UInt32) -> Bool {
        defer { previous = count }
        guard let previous, previous != count, now - lastReaction >= 0.12 else { return false }
        lastReaction = now
        return true
    }

    enum Signal { case none, typing, cancel }
    mutating func poll(enabled: Bool, now: TimeInterval,
                       secure: () -> Bool = { IsSecureEventInputEnabled() },
                       count: () -> UInt32 = { CGEventSource.counterForEventType(.combinedSessionState, eventType: .keyDown) }) -> Signal {
        guard enabled, !secure() else {
            let wasEnabled = previous != nil
            reset()
            return wasEnabled ? .cancel : .none
        }
        return sample(now: now, count: count()) ? .typing : .none
    }

    mutating func reset() {
        previous = nil
        lastReaction = -Double.infinity
    }
}

enum LoginItem {
    private static let label = "local.petcursor.desktop.login"
    private static var agentURL: URL { launchAgentURL(label) }
    private static var legacyURL: URL { launchAgentURL("local.catcursor.desktop.login") }

    private static func launchAgentURL(_ label: String) -> URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents")
            .appendingPathComponent("\(label).plist")
    }

    private static func containsAgent(_ url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path)
    }

    static var isEnabled: Bool {
        let hasAgent = containsAgent(agentURL) || containsAgent(legacyURL)
        if #available(macOS 13.0, *) {
            let status = SMAppService.mainApp.status
            return status == .enabled || status == .requiresApproval || hasAgent
        }
        return hasAgent
    }

    static var requiresApproval: Bool {
        if #available(macOS 13.0, *) { return SMAppService.mainApp.status == .requiresApproval }
        return false
    }

    @available(macOS 13.0, *)
    static func openApprovalSettings() { SMAppService.openSystemSettingsLoginItems() }

    static func setEnabled(_ enabled: Bool) throws {
        if #available(macOS 13.0, *) {
            let status = SMAppService.mainApp.status
            if enabled, status != .enabled, status != .requiresApproval {
                try SMAppService.mainApp.register()
            }
            if !enabled, status == .enabled || status == .requiresApproval {
                try SMAppService.mainApp.unregister()
            }
            // Keep the existing LaunchAgent until the new entry is approved.
            if enabled, SMAppService.mainApp.status != .enabled { return }
        } else if enabled {
            let entry: [String: Any] = ["Label": label, "RunAtLoad": true,
                                       "LimitLoadToSessionType": "Aqua",
                                       "ProgramArguments": ["/usr/bin/open", "-a", Bundle.main.bundlePath]]
            let plist = try PropertyListSerialization.data(fromPropertyList: entry, format: .xml, options: 0)
            try FileManager.default.createDirectory(at: agentURL.deletingLastPathComponent(),
                                                    withIntermediateDirectories: true)
            try plist.write(to: agentURL, options: .atomic)
        }
        if containsAgent(legacyURL) { try FileManager.default.removeItem(at: legacyURL) }
        if !enabled, containsAgent(agentURL) {
            try FileManager.default.removeItem(at: agentURL)
        }
    }
}

struct PowerState {
    let charging: Bool
    let lowBattery: Bool

    static func read() -> Self? {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let sources = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [AnyObject] else { return nil }
        for source in sources {
            guard let values = IOPSGetPowerSourceDescription(info, source)?.takeUnretainedValue() as? [String: Any],
                  values[kIOPSTypeKey] as? String == kIOPSInternalBatteryType else { continue }
            let current = values[kIOPSCurrentCapacityKey] as? Double ?? 100
            let max = values[kIOPSMaxCapacityKey] as? Double ?? 100
            let onBattery = values[kIOPSPowerSourceStateKey] as? String == kIOPSBatteryPowerValue
            return Self(charging: values[kIOPSIsChargingKey] as? Bool == true,
                        lowBattery: onBattery && max > 0 && current / max <= 0.2)
        }
        return nil
    }

    static var lowPowerMode: Bool {
        if #available(macOS 12.0, *) { return ProcessInfo.processInfo.isLowPowerModeEnabled }
        return false
    }
}

struct ActivityExclusions {
    private static let videoPlayers: Set<String> = [
        "com.apple.TV", "com.apple.QuickTimePlayerX", "org.videolan.vlc", "com.colliderli.iina",
        "com.apple.iMovieApp", "com.apple.FinalCut", "com.adobe.PremierePro",
    ]
    private static let videoCategories: Set<String> = [
        "public.app-category.video", "public.app-category.video-editing",
    ]
    private static let presentationApps: Set<String> = [
        "com.apple.iWork.Keynote", "com.microsoft.Powerpoint", "us.zoom.xos",
        "com.microsoft.teams", "com.microsoft.teams2", "com.apple.ScreenSharing",
    ]
    private var cache: (pid_t, String?)?

    mutating func shouldPause(_ preferences: PetPreferences, on screen: NSScreen) -> Bool {
        if preferences.pauseSharing {
            // A pair of secondary monitors can mirror each other independently.
            var count: UInt32 = 0
            if CGGetOnlineDisplayList(0, nil, &count) == .success, count > 1 {
                var displays = [CGDirectDisplayID](repeating: 0, count: Int(count))
                if CGGetOnlineDisplayList(count, &displays, &count) == .success,
                   displays.prefix(Int(count)).contains(where: { CGDisplayIsInMirrorSet($0) != 0 }) {
                    return true
                }
            }
        }
        guard let app = NSWorkspace.shared.frontmostApplication, let id = app.bundleIdentifier else { return false }
        if preferences.exclusions.contains(id) { return true }
        guard preferences.pauseFullscreen || preferences.pauseGames || preferences.pauseVideo || preferences.pauseSharing else {
            return false
        }
        if cache?.0 != app.processIdentifier {
            let category = app.bundleURL.flatMap(Bundle.init(url:))?
                .object(forInfoDictionaryKey: "LSApplicationCategoryType") as? String
            cache = (app.processIdentifier, category)
        }
        let category = cache?.1 ?? ""
        if preferences.pauseGames, category == "public.app-category.games" || category.hasSuffix("-games") {
            return true
        }
        let appliesToFullscreen = preferences.pauseFullscreen
            || (preferences.pauseVideo && (Self.videoPlayers.contains(id) || Self.videoCategories.contains(category)))
            || (preferences.pauseSharing && Self.presentationApps.contains(id))
        return appliesToFullscreen && Self.hasFullscreenWindow(for: app.processIdentifier, on: screen)
    }

    private static func hasFullscreenWindow(for pid: pid_t, on screen: NSScreen) -> Bool {
        guard let screenID = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber,
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
                as? [[String: Any]] else { return false }
        let display = CGDisplayBounds(screenID.uint32Value)
        let tolerance: CGFloat = 2
        return windows.contains { window in
            guard window[kCGWindowOwnerPID as String] as? pid_t == pid,
                  window[kCGWindowLayer as String] as? Int == 0,
                  let bounds = window[kCGWindowBounds as String] as? [String: Any],
                  let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { return false }
            return abs(rect.minX - display.minX) <= tolerance && abs(rect.minY - display.minY) <= tolerance
                && abs(rect.maxX - display.maxX) <= tolerance && abs(rect.maxY - display.maxY) <= tolerance
        }
    }
}
