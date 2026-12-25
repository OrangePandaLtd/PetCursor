import AppKit
import Darwin
import ImageIO

struct SpriteAtlas {
    static let cell = 64
    static let columns = 8
    static let baseRows = 31
    static let directionalRows = 55
    private static let pawRows = [9, 17, 21]
    let rows: Int
    private let tiles: [CGImage]

    init?(url: URL) {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
              image.width == Self.cell * Self.columns else { return nil }
        let rows = image.height / Self.cell
        guard image.height == Self.cell * rows,
              rows == Self.baseRows || rows == Self.directionalRows else { return nil }
        var tiles: [CGImage] = []
        for row in 0..<rows {
            for column in 0..<Self.columns {
                let rect = CGRect(x: column * Self.cell, y: row * Self.cell,
                                  width: Self.cell, height: Self.cell)
                guard let tile = image.cropping(to: rect) else { return nil }
                tiles.append(tile)
            }
        }
        self.rows = rows
        self.tiles = tiles
    }

    func sprite(for frame: CatFrame) -> (image: CGImage, rotation: CGFloat) {
        let base = tiles[frame.row * Self.columns + frame.column]
        guard let direction = frame.pawDirection,
              let paw = Self.pawRows.firstIndex(of: frame.row) else { return (base, 0) }
        if rows == Self.directionalRows {
            let row = Self.baseRows + direction * Self.pawRows.count + paw
            return (tiles[row * Self.columns + frame.column], 0)
        }
        return (base, CGFloat(2 - direction) * .pi / 4)
    }
}

final class SpriteView: NSView {
    var atlas: SpriteAtlas? {
        didSet { needsDisplay = true }
    }
    private var frameToDraw: CatFrame?
    private var drawHotspot = false

    init(atlas: SpriteAtlas? = nil) {
        self.atlas = atlas
        super.init(frame: .zero)
    }

    required init?(coder: NSCoder) { nil }
    override var isOpaque: Bool { false }

    func show(frame: CatFrame, hotspot: Bool) {
        guard frameToDraw != frame || drawHotspot != hotspot else { return }
        frameToDraw = frame
        drawHotspot = hotspot
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let atlas, let frameToDraw, let context = NSGraphicsContext.current?.cgContext else { return }
        context.clear(dirtyRect)
        context.interpolationQuality = .none
        context.saveGState()
        let sprite = atlas.sprite(for: frameToDraw)
        if sprite.rotation != 0 || frameToDraw.mirrored {
            context.translateBy(x: bounds.midX, y: bounds.midY)
            context.rotate(by: sprite.rotation)
            if frameToDraw.mirrored { context.scaleBy(x: -1, y: 1) }
            context.translateBy(x: -bounds.midX, y: -bounds.midY)
        }
        context.draw(sprite.image, in: bounds)
        context.restoreGState()

        if drawHotspot {
            context.setFillColor(NSColor.black.cgColor)
            context.fillEllipse(in: CGRect(x: bounds.midX - 2.5, y: bounds.midY - 2.5,
                                           width: 5, height: 5))
            context.setFillColor(NSColor.white.cgColor)
            context.fillEllipse(in: CGRect(x: bounds.midX - 1.5, y: bounds.midY - 1.5,
                                           width: 3, height: 3))
        }
    }
}

final class PointerMarkerView: NSView {
    var precise = false {
        didSet { if oldValue != precise { needsDisplay = true } }
    }
    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        context.clear(dirtyRect)
        if precise {
            context.setFillColor(NSColor.white.cgColor)
            context.fillEllipse(in: bounds.insetBy(dx: 5.8, dy: 5.8))
            context.setFillColor(NSColor.black.cgColor)
            context.fillEllipse(in: bounds.insetBy(dx: 7, dy: 7))
            return
        }
        let circles: [(radius: CGFloat, alpha: CGFloat)] = [(7.5, 0.1), (6, 0.18), (4.5, 0.32)]
        for (radius, alpha) in circles {
            context.setFillColor(red: 60 / 255, green: 60 / 255, blue: 58 / 255, alpha: alpha)
            context.fillEllipse(in: CGRect(x: bounds.midX - radius, y: bounds.midY - radius,
                                           width: 2 * radius, height: 2 * radius))
        }
    }
}

final class OverlayWindow: NSPanel {
    init(view: NSView, side: CGFloat = 64, title: String = "PetCursor") {
        super.init(contentRect: CGRect(x: 0, y: 0, width: side, height: side),
                   styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        self.title = title
        backgroundColor = .clear
        isOpaque = false
        hasShadow = false
        ignoresMouseEvents = true
        hidesOnDeactivate = false
        // Telegram's video viewer and contextual menus use popUpMenu.
        // Use the next public overlay layer, leaving system UI above us.
        let base = max(Int(CGWindowLevelForKey(.overlayWindow)), NSWindow.Level.popUpMenu.rawValue + 1)
        level = NSWindow.Level(rawValue: base + (view is PointerMarkerView ? 1 : 0))
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        if #available(macOS 13.0, *) { collectionBehavior.insert(.canJoinAllApplications) }
        isExcludedFromWindowsMenu = true
        contentView = view
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }

    func place(at center: CGPoint, side: CGFloat, scale: CGFloat) {
        let x = center.x - side / 2
        let y = center.y - side / 2
        let rect = CGRect(x: (x * scale).rounded() / scale, y: (y * scale).rounded() / scale,
                          width: side, height: side)
        if frame != rect { setFrame(rect, display: false) }
    }

    static func containsPointer(_ pointer: CGPoint, in frame: CGRect) -> Bool {
        // AppKit flips the display's coordinates, including its top edge.
        pointer.x >= frame.minX && pointer.x < frame.maxX &&
            pointer.y > frame.minY && pointer.y <= frame.maxY
    }
}

final class CursorVisibility {
    private(set) var hidden = false
    private let show: (CGDirectDisplayID) -> CGError
    private let hide: (CGDirectDisplayID) -> CGError
    private let isVisible: () -> Bool

    init(show: @escaping (CGDirectDisplayID) -> CGError = CGDisplayShowCursor,
         hide: @escaping (CGDirectDisplayID) -> CGError = CGDisplayHideCursor,
         isVisible: @escaping () -> Bool = BackgroundCursor.isVisible) {
        self.show = show
        self.hide = hide
        self.isVisible = isVisible
    }

    func setHidden(_ shouldHide: Bool) {
        let display = CGMainDisplayID()
        if hidden {
            // WindowServer can show the pointer while our hide request still counts.
            // Release that request before issuing another one.
            guard !shouldHide || isVisible(), show(display) == .success else { return }
            hidden = false
        }
        if shouldHide { hidden = hide(display) == .success }
    }
}

struct FrameCadence {
    static func rate(state: String?, recentlyActive: Bool, displayRate: Int,
                     energySaving: Bool, lowPower: Bool) -> Int {
        let active = lowPower || energySaving ? 60 : min(max(displayRate, 60), 120)
        guard !recentlyActive else { return active }
        switch state {
        case "idle": return 24
        case "sit": return 15
        case "sleep": return 10
        default: return active
        }
    }
}

struct RenderMeasurements {
    struct Sample {
        let framesPerSecond: Double
        let milliseconds: Double
        let renderer: String
        let state: String
    }

    private var windowStart: Double?
    private var frames = 0
    private var totalDuration = 0.0
    private var renderer: String?
    private(set) var latest: Sample?

    mutating func record(now: Double, duration: Double, renderer: String, state: String?) {
        if renderer != self.renderer { resetWindow() }
        self.renderer = renderer
        if windowStart == nil { windowStart = now - duration }
        guard let windowStart else { return }
        frames += 1
        totalDuration += duration
        let elapsed = now - windowStart
        guard elapsed >= 1 else { return }
        latest = Sample(framesPerSecond: Double(frames) / elapsed, milliseconds: totalDuration * 1000 / Double(frames),
                        renderer: renderer, state: state ?? "—")
        self.windowStart = now
        frames = 0
        totalDuration = 0
    }

    mutating func resetWindow() {
        windowStart = nil
        frames = 0
        totalDuration = 0
    }
}

final class PetCursorApp: NSObject, NSApplicationDelegate, NSMenuDelegate {
    static var characters: [Pet] = []
    static let atlasNames = ["cat", "black", "noir"]

    private let defaults = UserDefaults.standard
    private var preferences: PetPreferences
    private var skinIndex: Int
    private var fallbackSkinIndex: Int
    private let canHideCursor = BackgroundCursor.enable()
    private var enabled = true
    private var awake = true
    private var sessionActive = true
    private var menuOpen = false
    private var settingsOpen = false
    private var overlayActive = false
    private var animation = SpriteAnimation()
    private let liveRenderer = LivePetRenderer()
    private var liveEvents: [LivePetEvent] = []
    private var liveButtons = 0
    private var resetLive = true
    private var urgentFrameQueued = false
    private var liveAnchor: CGPoint?
    private var liveMarkerOpacity: CGFloat = 0
    private var liveState: String?
    private var lastPointer: CGPoint?
    private var screens: [NSScreen] = []
    private var displayRates: [ObjectIdentifier: Int] = [:]
    private var lastInput = -Double.infinity
    private var departureTime: Double?
    private var fileDragVersion: Int?
    private var nextFileDragSample = 0.0
    private var sentFileDrag = false
    private var checkedSystemAt = -Double.infinity
    private var checkedExclusionsAt = -Double.infinity
    private var exclusionsDisplay: CGRect?
    private var excluded = false
    private var exclusions = ActivityExclusions()
    private var lowPower = false
    private var power: PowerState?
    private var targetFPS = 60
    private var measurements = RenderMeasurements()
    private var volume = VolumeMonitor()
    private var pendingVolumeChange: Double?
    private let audio = ReactionAudio()
    private let cursor = CursorVisibility()
    private let shortcut = PauseShortcut()
    private let spriteView: SpriteView
    private let overlay: OverlayWindow
    private let markerOverlay = OverlayWindow(view: PointerMarkerView(), side: 18, title: "PetCursor Pointer Marker")
    private var settings: SettingsModel!
    private var settingsWindow: SettingsWindow?
    private let updates = UpdateCheck()
    private var checkingUpdates = false
    private var statusItem: NSStatusItem?
    private var timer: Timer?
    private var mouseMonitor: Any?
    private var volumeKeyMonitor: Any?
    private var typingActivity = TypingActivity()
    private var signalHandlers: [DispatchSourceSignal] = []
    private var pauseItem: NSMenuItem?
    private var cursorItem: NSMenuItem?
    private var soundItem: NSMenuItem?
    private var skinItems: [NSMenuItem] = []

    override init() {
        preferences = PetPreferences(defaults: defaults)
        let index = defaults.object(forKey: "skinIndex") as? Int ?? 2
        let savedID = defaults.string(forKey: "petID")
        skinIndex = savedID.flatMap { id in Self.characters.firstIndex { $0.id == id } }
            ?? (Self.characters.indices.contains(index) ? index : 2)
        let fallback = defaults.object(forKey: "fallbackSkinIndex") as? Int ?? 2
        fallbackSkinIndex = Self.characters[skinIndex].fallback.flatMap(Self.atlasNames.firstIndex(of:))
            ?? (Self.atlasNames.indices.contains(fallback) ? fallback : 2)
        spriteView = SpriteView()
        let container = NSView(frame: NSRect(x: 0, y: 0, width: 64, height: 64))
        liveRenderer.view.frame = container.bounds
        container.addSubview(liveRenderer.view)
        spriteView.isHidden = true
        container.addSubview(spriteView)
        overlay = OverlayWindow(view: container)
        super.init()
        settings = SettingsModel(preferences: preferences, pets: Self.characters, canHideCursor: canHideCursor)
        settings.petIndex = skinIndex
        settings.onPreferences = { [weak self] in self?.applyPreferences($0) }
        settings.onPet = { [weak self] in self?.selectPet($0) }
        settings.onLogin = { [weak self] in self?.toggleLogin($0) }
        settings.onUpdateCheck = { [weak self] in self?.checkUpdates() }
        settings.onExport = { [weak self] in self?.exportDiagnostics() }
    }

    private var hideCursor: Bool { canHideCursor && preferences.cursorMode != .normal }
    private var canShowOverlay: Bool {
        enabled && awake && sessionActive && !menuOpen && !settingsOpen
            && !(NSApp.isActive && settingsWindow?.window?.attachedSheet != nil)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        settings.record("Приложение запущено")
        liveRenderer.onReady = { [weak self] in self?.tick() }
        liveRenderer.onFailure = { [weak self] message in
            guard let self else { return }
            self.settings.record("WebKit: \(message). Используется запасной рендерер.")
            self.audio.stop()
            self.liveAnchor = nil
            self.liveMarkerOpacity = 0
            self.liveState = nil
            self.resetLive = true
            self.animation = SpriteAnimation()
            self.cursor.setHidden(false)
            self.updateMarker(at: NSEvent.mouseLocation, opacity: 1)
            self.refreshDiagnostics()
        }
        refreshScreens()
        NotificationCenter.default.addObserver(self, selector: #selector(displayConfigurationChanged),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
        configureMenu()
        applyPreferences(preferences, initial: true)
        shortcut.action = { [weak self] in self?.toggleEnabled() }
        for (name, selector) in [
            (NSWorkspace.willSleepNotification, #selector(willSleep)),
            (NSWorkspace.didWakeNotification, #selector(didWake)),
            (NSWorkspace.sessionDidResignActiveNotification, #selector(sessionDidResign)),
            (NSWorkspace.sessionDidBecomeActiveNotification, #selector(sessionDidBecomeActive)),
            (NSWorkspace.didActivateApplicationNotification, #selector(foregroundChanged)),
            (NSWorkspace.activeSpaceDidChangeNotification, #selector(foregroundChanged)),
        ] {
            NSWorkspace.shared.notificationCenter.addObserver(self, selector: selector, name: name, object: nil)
        }
        mouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [
            .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged,
            .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel,
            .leftMouseUp, .rightMouseUp, .otherMouseUp,
        ]) { [weak self] event in self?.handleMouse(event) }
        volumeKeyMonitor = NSEvent.addGlobalMonitorForEvents(matching: .systemDefined) { [weak self] event in
            guard let self, self.canShowOverlay, self.volume.acceptsMediaKeyFallback,
                  isVolumeMediaKeyDown(subtype: event.subtype.rawValue, data: event.data1) else { return }
            self.pendingVolumeChange = ProcessInfo.processInfo.systemUptime
            self.requestImmediateFrame()
        }
        for signum in [SIGTERM, SIGINT] {
            signal(signum, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: signum, queue: .main)
            source.setEventHandler { NSApp.terminate(nil) }
            source.resume()
            signalHandlers.append(source)
        }
        tick()
        if CommandLine.arguments.contains("--settings") { openSettings() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        timer?.invalidate()
        for monitor in [mouseMonitor, volumeKeyMonitor].compactMap({ $0 }) {
            NSEvent.removeMonitor(monitor)
        }
        shortcut.unregister()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        NotificationCenter.default.removeObserver(self)
        suspendOverlay()
    }

    private func configureMenu() {
        let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "pawprint.fill", accessibilityDescription: "PetCursor")
        if statusItem.button?.image == nil { statusItem.button?.title = "🐾" }
        statusItem.button?.toolTip = "PetCursor"
        let menu = NSMenu()
        menu.delegate = self
        let pause = item("Пауза", #selector(toggleEnabled))
        let cursor = item("Скрывать системный курсор", #selector(toggleCursor))
        let sound = item("Звук", #selector(toggleSound))
        pauseItem = pause
        cursorItem = cursor
        soundItem = sound
        if !canHideCursor {
            cursor.title = "Скрытие курсора недоступно"
            cursor.action = nil
            cursor.isEnabled = false
        }
        [pause, cursor, sound, .separator()].forEach(menu.addItem)
        let skin = NSMenuItem(title: "Питомец", action: nil, keyEquivalent: "")
        let skinMenu = NSMenu()
        for (index, character) in Self.characters.enumerated() {
            let skinItem = item(character.title, #selector(setSkin(_:)), tag: index)
            skinItems.append(skinItem)
            skinMenu.addItem(skinItem)
        }
        skin.submenu = skinMenu
        menu.addItem(skin)
        menu.addItem(item("Настройки…", #selector(openSettings), key: ","))
        menu.addItem(item("О PetCursor…", #selector(openAbout)))
        if canHideCursor { menu.addItem(item("Восстановить системную стрелку", #selector(restorePointer))) }
        menu.addItem(.separator())
        menu.addItem(item("Выйти", #selector(quit), key: "q"))
        statusItem.menu = menu
        self.statusItem = statusItem
        updateChecks()
    }

    private func item(_ title: String, _ action: Selector, tag: Int = 0, key: String = "") -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.target = self
        item.tag = tag
        return item
    }

    private func updateChecks() {
        pauseItem?.title = enabled ? "Пауза" : "Продолжить"
        cursorItem?.state = hideCursor ? .on : .off
        soundItem?.state = preferences.soundEnabled && !preferences.nightMode ? .on : .off
        for item in skinItems { item.state = item.tag == skinIndex ? .on : .off }
    }

    func menuWillOpen(_ menu: NSMenu) {
        menuOpen = true
        suspendOverlay()
    }

    func menuDidClose(_ menu: NSMenu) {
        menuOpen = false
        DispatchQueue.main.async { [weak self] in self?.tick() }
    }

    @objc private func openSettings() { showSettings(.appearance) }
    @objc private func openAbout() { showSettings(.about) }

    private func showSettings(_ page: SettingsModel.Page) {
        settingsOpen = true
        suspendOverlay()
        refreshDiagnostics()
        settings.page = page
        if settingsWindow == nil {
            settingsWindow = SettingsWindow(model: settings)
            settingsWindow?.onFocus = { [weak self] focused in
                self?.settingsOpen = focused
                self?.tick()
            }
        }
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.showWindow(nil)
        settingsWindow?.window?.makeKeyAndOrderFront(nil)
    }

    private func applyPreferences(_ values: PetPreferences, initial: Bool = false) {
        let previous = preferences
        preferences = values
        if !initial { values.save(to: defaults) }
        audio.configure(values)
        overlay.alphaValue = values.opacity
        if !hideCursor { cursor.setHidden(false) }
        updateChecks()
        if initial || values.hotkeyEnabled != previous.hotkeyEnabled {
            let status = values.hotkeyEnabled ? shortcut.register() : noErr
            if !values.hotkeyEnabled { shortcut.unregister() }
            settings.shortcutError = status == noErr ? "" : "Сочетание недоступно. Код macOS: \(status)."
            if status != noErr { settings.record(settings.shortcutError) }
        }
        if initial || values.typingEnabled != previous.typingEnabled { typingActivity.reset() }
        checkedExclusionsAt = -.infinity
        if !initial { tick() }
    }

    private func toggleLogin(_ enabled: Bool) {
        do {
            try LoginItem.setEnabled(enabled)
            settings.record(enabled ? "Автозапуск включён" : "Автозапуск отключён")
        } catch {
            let alert = NSAlert(error: error)
            alert.messageText = "Не удалось изменить запуск при входе"
            if let window = settingsWindow?.window { alert.beginSheetModal(for: window) }
            settings.record(alert.messageText)
        }
        refreshDiagnostics()
    }

    private func exportDiagnostics() {
        guard let window = settingsWindow?.window else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "PetCursor.log"
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let self, let url = panel.url else { return }
            do {
                try self.settings.report.write(to: url, atomically: true, encoding: .utf8)
            } catch {
                self.settings.record("Не удалось сохранить журнал: \(error.localizedDescription)")
            }
        }
    }

    private func checkUpdates() {
        guard !checkingUpdates, let window = settingsWindow?.window else { return }
        let source = preferences.updateManifest.trimmingCharacters(in: .whitespacesAndNewlines)
        if !source.isEmpty {
            guard let url = URL(string: source), ReleaseManifest.isHTTPS(url) else {
                settings.updateStatus = "Укажи корректный HTTPS-адрес."
                return
            }
            checkingUpdates = true
            settings.updateStatus = "Проверка…"
            updates.fetch(url) { [weak self] in self?.showUpdateResult($0) }
        } else {
            let panel = NSOpenPanel()
            panel.title = "Выбери updates.json"
            panel.allowedContentTypes = [.json]
            panel.beginSheetModal(for: window) { [weak self] response in
                guard response == .OK, let self, let url = panel.url else { return }
                self.showUpdateResult(Result { try self.updates.localManifest(at: url) })
            }
        }
    }

    private func showUpdateResult(_ result: Result<ReleaseManifest, Error>) {
        checkingUpdates = false
        switch result {
        case .failure(let error): settings.updateStatus = error.localizedDescription
        case .success(let release):
            guard release.isNewer(than: SettingsModel.version) else {
                settings.updateStatus = "Установлена актуальная версия."
                return
            }
            settings.updateStatus = "Доступна версия \(release.version)."
            guard let window = settingsWindow?.window, window.isVisible else { return }
            let alert = NSAlert()
            alert.messageText = settings.updateStatus
            alert.informativeText = "Открыть страницу загрузки в браузере?\n\(release.url.absoluteString)"
            alert.addButton(withTitle: "Открыть страницу")
            alert.addButton(withTitle: "Закрыть")
            alert.beginSheetModal(for: window) { response in
                if response == .alertFirstButtonReturn { NSWorkspace.shared.open(release.url) }
            }
        }
    }

    private func refreshDiagnostics() {
        if settingsOpen || settingsWindow?.window?.isVisible == true {
            let login = LoginItem.isEnabled, approval = LoginItem.requiresApproval
            if settings.startsAtLogin != login { settings.startsAtLogin = login }
            if settings.loginApproval != approval { settings.loginApproval = approval }
        }
        let status = overlayActive ? "Активен" : "Пауза"
        let battery = power.map { $0.charging ? "заряжается" : $0.lowBattery ? "низкий заряд" : "нормальный заряд" }
            ?? "недоступна"
        let measured = measurements.latest.map { sample in
            String(format: "Последний замер: %.1f кадр/с · %.2f мс/кадр · %@ · %@",
                   sample.framesPerSecond, sample.milliseconds, sample.renderer, sample.state)
        } ?? "Ожидается первый замер частоты кадров"
        let diagnostics = "\(ProcessInfo.processInfo.operatingSystemVersionString)\n"
            + "\(status) · \(liveRenderer.status) · лимит \(targetFPS) кадр/с\n"
            + measured + "\n"
            + "Звуков: \(audio.loadedCount) · Батарея: \(battery) · Реакция на печать: \(preferences.typingEnabled ? "включена" : "выключена")"
        if settings.diagnostics != diagnostics { settings.diagnostics = diagnostics }
    }

    @objc private func toggleEnabled() {
        enabled.toggle()
        updateChecks()
        if !enabled {
            suspendOverlay()
            liveRenderer.unload()
            spriteView.atlas = nil
        } else if let container = overlay.contentView {
            liveRenderer.resume(in: container)
        }
        volume = VolumeMonitor()
        pendingVolumeChange = nil
        tick()
    }

    @objc private func toggleCursor() {
        settings.change(\.cursorMode, to: hideCursor ? .normal : .dynamic)
    }

    @objc private func restorePointer() {
        settings.change(\.cursorMode, to: .normal)
        cursor.setHidden(false)
    }

    @objc private func toggleSound() {
        var values = preferences
        if values.nightMode { values.nightMode = false; values.soundEnabled = true }
        else { values.soundEnabled.toggle() }
        settings.set(values)
    }

    @objc private func setSkin(_ sender: NSMenuItem) { selectPet(sender.tag) }

    private func selectPet(_ index: Int) {
        guard Self.characters.indices.contains(index), skinIndex != index else { return }
        suspendOverlay()
        skinIndex = index
        settings.petIndex = index
        if let fallback = Self.characters[index].fallback.flatMap(Self.atlasNames.firstIndex(of:)) {
            fallbackSkinIndex = fallback
            spriteView.atlas = nil
        }
        defaults.set(index, forKey: "skinIndex")
        defaults.set(Self.characters[index].id, forKey: "petID")
        defaults.set(fallbackSkinIndex, forKey: "fallbackSkinIndex")
        updateChecks()
        tick()
    }

    @objc private func quit() { NSApp.terminate(nil) }

    @objc private func willSleep() {
        awake = false
        suspendOverlay()
    }

    @objc private func didWake() {
        volume = VolumeMonitor()
        pendingVolumeChange = nil
        checkedSystemAt = -.infinity
        awake = true
        tick()
    }

    @objc private func sessionDidResign() {
        sessionActive = false
        suspendOverlay()
    }

    @objc private func sessionDidBecomeActive() {
        volume = VolumeMonitor()
        pendingVolumeChange = nil
        checkedSystemAt = -.infinity
        sessionActive = true
        tick()
    }

    private func refreshScreens() {
        screens = NSScreen.screens
        if #available(macOS 12.0, *) {
            displayRates = Dictionary(uniqueKeysWithValues: screens.map { (ObjectIdentifier($0), $0.maximumFramesPerSecond) })
        }
    }

    @objc private func displayConfigurationChanged() {
        refreshScreens()
        foregroundChanged()
    }

    @objc private func foregroundChanged() {
        checkedExclusionsAt = -.infinity
        tick()
    }

    private func suspendOverlay() {
        let wasActive = overlayActive
        overlayActive = false
        liveAnchor = nil
        liveMarkerOpacity = 0
        if wasActive {
            typingActivity.reset()
            departureTime = ProcessInfo.processInfo.systemUptime
            measurements.resetWindow()
            liveEvents.removeAll(keepingCapacity: true)
            liveButtons = 0
            fileDragVersion = nil
            resetLive = true
            liveState = nil
            lastPointer = nil
        }
        audio.stop()
        cursor.setHidden(false)
        // Keep the marker until WindowServer has restored the pointer.
        updateMarker(at: NSEvent.mouseLocation, opacity: 1)
        if wasActive || overlay.isVisible {
            overlay.orderOut(nil)
            animation = SpriteAnimation()
            liveRenderer.suspend()
        }
    }

    private func enqueue(_ event: LivePetEvent) {
        if liveEvents.count >= 128 {
            liveEvents.removeAll(keepingCapacity: true)
            resetLive = true
        }
        liveEvents.append(event)
    }

    private func pressAction(for buttons: Int) -> LivePetAction {
        if buttons & 4 != 0 || buttons & 3 == 3 { return .both }
        return buttons & 2 != 0 ? .right : .left
    }

    private func pressEvent(_ side: LivePetAction, at position: CGPoint) -> LivePetEvent {
        let top = screens.first?.frame.maxY ?? 0
        return .press(side, CGPoint(x: position.x, y: top - position.y))
    }

    private func pressLiveButton(_ button: Int, at position: CGPoint) {
        let bit = 1 << button
        guard liveButtons & bit == 0 else { return }
        liveButtons |= bit
        enqueue(pressEvent(pressAction(for: liveButtons), at: position))
    }

    private func handleMouse(_ event: NSEvent) {
        guard overlayActive else { return }
        let now = ProcessInfo.processInfo.systemUptime
        switch event.type {
        case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
            if event.type == .leftMouseDragged, detectFileDrag(now: now) { requestImmediateFrame() }
            if now - lastInput > 0.2 || targetFPS < 60 {
                lastInput = now
                tick()
            }
            return
        case .scrollWheel:
            guard event.momentumPhase.isEmpty, event.scrollingDeltaX != 0 || event.scrollingDeltaY != 0 else { return }
            let delta = event.scrollingDeltaY == 0 ? event.scrollingDeltaX : event.scrollingDeltaY
            enqueue(.wheel(-delta * (event.hasPreciseScrollingDeltas ? 1 : 16)))
            if liveRenderer.needsFallback { animation.scroll(now: now) }
        case .leftMouseUp, .rightMouseUp, .otherMouseUp:
            if event.type == .leftMouseUp { fileDragVersion = nil }
            let hadButtons = liveButtons != 0
            liveButtons &= ~(1 << event.buttonNumber)
            if hadButtons, liveButtons == 0 { enqueue(.action(.up)) }
            if liveRenderer.needsFallback, NSEvent.pressedMouseButtons == 0 { animation.release(now: now) }
        default:
            if event.type == .leftMouseDown, preferences.personality,
               NSWorkspace.shared.frontmostApplication?.bundleIdentifier == "com.apple.finder" {
                fileDragVersion = NSPasteboard(name: .drag).changeCount
                sentFileDrag = false
                nextFileDragSample = now
            }
            let position = event.cgEvent?.unflippedLocation ?? NSEvent.mouseLocation
            pressLiveButton(event.buttonNumber, at: position)
            if liveRenderer.needsFallback {
                animation.press(at: position, right: event.type == .rightMouseDown,
                                both: event.buttonNumber == 2, now: now)
            }
        }
        lastInput = now
        requestImmediateFrame()
    }

    private func detectFileDrag(now: Double) -> Bool {
        guard let version = fileDragVersion, !sentFileDrag, now >= nextFileDragSample else { return false }
        nextFileDragSample = now + 0.12
        let pasteboard = NSPasteboard(name: .drag)
        guard version != pasteboard.changeCount, pasteboard.availableType(from: [.fileURL]) != nil else { return false }
        sentFileDrag = true
        enqueue(.action(.file))
        return true
    }

    private func requestImmediateFrame() {
        urgentFrameQueued = true
        if !liveRenderer.hasPendingFrame { tick() }
    }

    private func updateMarker(at pointer: CGPoint, opacity: CGFloat) {
        let opacity = cursor.hidden && !hideCursor ? 1 : opacity
        guard cursor.hidden, opacity > 0 else {
            if markerOverlay.isVisible { markerOverlay.orderOut(nil) }
            return
        }
        let scale = screens.first(where: {
            OverlayWindow.containsPointer(pointer, in: $0.frame)
        })?.backingScaleFactor ?? markerOverlay.backingScaleFactor
        (markerOverlay.contentView as? PointerMarkerView)?.precise = preferences.cursorMode == .precise
        markerOverlay.alphaValue = opacity
        markerOverlay.place(at: pointer, side: markerOverlay.frame.width, scale: scale)
        if !markerOverlay.isVisible || !markerOverlay.isOnActiveSpace { markerOverlay.orderFrontRegardless() }
    }

    private func reveal(_ live: Bool) {
        liveRenderer.view.isHidden = !live
        if live, spriteView.atlas != nil { spriteView.atlas = nil }
        spriteView.isHidden = live
        if !overlay.isVisible || !overlay.isOnActiveSpace { overlay.orderFrontRegardless() }
    }

    private func renderLive(at pointer: CGPoint, screen: NSScreen, size: CGFloat, side: CGFloat,
                            buttons: Int, marker: Bool) {
        if liveRenderer.hasPendingFrame { urgentFrameQueued = true }
        guard liveRenderer.acceptsFrames else {
            if liveRenderer.needsFallback {
                liveEvents.removeAll(keepingCapacity: true)
                resetLive = true
            }
            return
        }
        let events = resetLive ? [.action(.reset)] + liveEvents : liveEvents
        let primaryTop = screens.first?.frame.maxY ?? 0
        let overlayCenter = CGPoint(x: overlay.frame.midX, y: overlay.frame.midY)
        let pet = Self.characters[skinIndex]
        let edges = screen.frame.insetBy(dx: 8, dy: 8)
        let frame = LivePetFrame(x: pointer.x, y: primaryTop - pointer.y, width: side, height: side,
                                 size: size, coat: pet.id, buttons: buttons, events: events,
                                 marker: marker, centerX: overlayCenter.x, centerY: primaryTop - overlayCenter.y,
                                 settings: preferences.liveSettings(),
                                 edgeX: pointer.x < edges.minX ? -1 : pointer.x > edges.maxX ? 1 : 0,
                                 edgeY: pointer.y > edges.maxY ? -1 : pointer.y < edges.minY ? 1 : 0)
        let wasUsingFallback = liveRenderer.needsFallback
        let started = ProcessInfo.processInfo.systemUptime
        if liveRenderer.render(frame, didRender: { [weak self] result in
            guard let self, self.overlayActive else { return }
            self.liveState = result.state
            let completed = ProcessInfo.processInfo.systemUptime
            self.measurements.record(now: completed, duration: completed - started, renderer: "WebKit", state: result.state)
            self.liveAnchor = result.anchor.map { CGPoint(x: $0.x, y: primaryTop - $0.y) }
            if let anchor = self.liveAnchor {
                let scale = self.screens.first(where: {
                    OverlayWindow.containsPointer(anchor, in: $0.frame)
                })?.backingScaleFactor ?? screen.backingScaleFactor
                self.overlay.place(at: anchor, side: side, scale: scale)
            } else {
                self.overlay.place(at: NSEvent.mouseLocation, side: side, scale: screen.backingScaleFactor)
            }
            self.liveMarkerOpacity = result.markerOpacity
            self.cursor.setHidden(self.hideCursor)
            self.updateMarker(at: NSEvent.mouseLocation, opacity: self.liveMarkerOpacity)
            self.reveal(true)
            if wasUsingFallback { self.settings.record("Рендерер WebKit восстановлен") }
            if result.woke { self.audio.stop(.sleep) }
            if let sound = result.sound {
                self.audio.play(sound, voice: PetVoice(character: pet.voice), now: ProcessInfo.processInfo.systemUptime)
            }
            if self.urgentFrameQueued { self.tick() }
        }) {
            liveEvents.removeAll(keepingCapacity: true)
            resetLive = false
            urgentFrameQueued = false
        }
    }

    private func sampleSystem(now: Double) {
        guard now - checkedSystemAt >= 1 else { return }
        checkedSystemAt = now
        lowPower = PowerState.lowPowerMode
        let previous = power
        power = PowerState.read()
        if overlayActive, let previous, let power {
            if power.lowBattery, !previous.lowBattery { enqueue(.action(.lowBattery)) }
            if power.charging, !previous.charging { enqueue(.action(.charging)) }
        }
        if settingsWindow?.window?.isVisible == true {
            refreshDiagnostics()
        }
    }

    private func renderFallback(at pointer: CGPoint, screen: NSScreen, buttons: Int, now: Double, size: CGFloat, side: CGFloat) {
        let started = ProcessInfo.processInfo.systemUptime
        animation.sleepSeconds = preferences.sleepSeconds
        animation.sensitivity = preferences.sensitivity
        let frame = animation.update(at: pointer, buttons: buttons, now: now)
        liveState = animation.pose.rawValue
        overlay.place(at: pointer, side: side, scale: screen.backingScaleFactor)
        updateMarker(at: pointer, opacity: 0)
        if animation.pose != .sleep { audio.stop(.sleep) }
        if let sound = animation.startedSound {
            audio.play(sound, voice: .cat, now: now)
        }
        let x = (side - size) / 2 + (cursor.hidden ? 0 : 12)
        let y = (side - size) / 2 - (cursor.hidden ? 0 : 14)
        let catRect = CGRect(x: x, y: y, width: size, height: size)
        if spriteView.frame != catRect { spriteView.frame = catRect }
        let hotspot = cursor.hidden && (preferences.cursorMode == .precise || animation.showsDynamicMarker)
        if spriteView.atlas == nil {
            spriteView.atlas = loadAtlas(Self.atlasNames[fallbackSkinIndex])
        }
        spriteView.show(frame: frame, hotspot: hotspot)
        reveal(false)
        let completed = ProcessInfo.processInfo.systemUptime
        measurements.record(now: completed, duration: completed - started, renderer: "PNG", state: liveState)
    }

    private func scheduleTick(_ interval: TimeInterval) {
        let next = Timer(timeInterval: interval, target: self, selector: #selector(tick), userInfo: nil, repeats: false)
        next.tolerance = interval / 12
        timer = next
        RunLoop.main.add(next, forMode: .common)
    }

    @objc private func tick() {
        timer?.invalidate()
        var interval = 0.25
        defer { scheduleTick(interval) }
        let now = ProcessInfo.processInfo.systemUptime
        sampleSystem(now: now)
        guard canShowOverlay else {
            if overlayActive || cursor.hidden || overlay.isVisible { suspendOverlay() }
            interval = 1
            return
        }
        let pointer = NSEvent.mouseLocation
        guard let screen = screens.first(where: { OverlayWindow.containsPointer(pointer, in: $0.frame) }) else {
            suspendOverlay()
            return
        }
        if now - checkedExclusionsAt >= 0.5 || exclusionsDisplay != screen.frame {
            checkedExclusionsAt = now
            exclusionsDisplay = screen.frame
            excluded = exclusions.shouldPause(preferences, on: screen)
        }
        guard !excluded else {
            suspendOverlay()
            return
        }
        overlayActive = true
        if let departureTime {
            if now - departureTime >= 5 { enqueue(.action(.return)) }
            self.departureTime = nil
        }
        switch typingActivity.poll(enabled: preferences.typingEnabled && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, now: now) {
        case .none: break
        case .cancel:
            animation.cancelTyping()
            enqueue(.action(.cancelTyping))
        case .typing:
            lastInput = now
            if liveRenderer.needsFallback { animation.typing(now: now) }
            enqueue(.action(.typing))
        }
        if lastPointer != pointer {
            lastPointer = pointer
            lastInput = now
        }
        if volume.update(now: now) { pendingVolumeChange = now }
        if let pendingVolumeChange {
            if now - pendingVolumeChange <= 1.2 {
                if liveRenderer.needsFallback { animation.volumeChanged(now: now) }
                enqueue(.action(.volume))
            }
            self.pendingVolumeChange = nil
        }
        let buttons = NSEvent.pressedMouseButtons
        if mouseMonitor == nil, buttons != liveButtons {
            if resetLive {
                liveButtons = buttons
            } else {
                liveButtons &= buttons
                for button in 0..<Int.bitWidth where buttons & (1 << button) != 0 {
                    pressLiveButton(button, at: pointer)
                }
                if buttons == 0 { enqueue(.action(.up)) }
            }
        }
        let size = CGFloat(preferences.size)
        // The marker has its own panel. Protocol 3 follows the body, so
        // the WebView only needs space for the pose, effects and held item.
        let side = ceil(size * 1.125) * 2
        if liveRenderer.isDisplaying || liveRenderer.needsFallback { cursor.setHidden(hideCursor) }
        // Never drag a stale WebKit frame to the new cursor position.
        // During live rendering the JS result supplies the true window center.
        if !liveRenderer.isDisplaying && liveAnchor == nil { overlay.place(at: pointer, side: side, scale: screen.backingScaleFactor) }
        updateMarker(at: pointer, opacity: liveMarkerOpacity)
        renderLive(at: pointer, screen: screen, size: size, side: side, buttons: buttons,
                   marker: cursor.hidden || (!liveRenderer.isDisplaying && hideCursor))
        if liveRenderer.needsFallback {
            renderFallback(at: pointer, screen: screen, buttons: buttons, now: now, size: size, side: side)
        }
        let displayRate = displayRates[ObjectIdentifier(screen)] ?? 60
        targetFPS = FrameCadence.rate(state: liveState, recentlyActive: now - lastInput < 0.18 || buttons != 0,
                                      displayRate: displayRate, energySaving: preferences.energySaving, lowPower: lowPower)
        interval = max(0.001, 1 / Double(targetFPS) - (ProcessInfo.processInfo.systemUptime - now))
    }
}

func loadAtlas(_ name: String) -> SpriteAtlas {
    guard let url = Bundle.main.url(forResource: name, withExtension: "png"),
          let atlas = SpriteAtlas(url: url) else {
        FileHandle.standardError.write(Data("PetCursor: missing or invalid \(name).png\n".utf8))
        exit(EXIT_FAILURE)
    }
    return atlas
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let pets = Pet.load() else {
    FileHandle.standardError.write(Data("PetCursor: missing or invalid pets.json\n".utf8))
    exit(EXIT_FAILURE)
}
PetCursorApp.characters = pets
if CommandLine.arguments.contains("--self-test") {
    runSelfTest(atlases: PetCursorApp.atlasNames.map(loadAtlas))
    exit(EXIT_SUCCESS)
}
if let domain = Bundle.main.bundleIdentifier {
    PetPreferences.migrateStoredPreferences(currentDomain: domain)
}
let delegate = PetCursorApp()
app.delegate = delegate
app.run()
