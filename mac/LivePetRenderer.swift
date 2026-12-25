import AppKit
import WebKit

enum LivePetAction: String, Encodable {
    case left, right, both, up, volume, reset
    case typing, cancelTyping, lowBattery, charging, `return`, file
}

enum LivePetEvent: Encodable {
    case action(LivePetAction)
    case wheel(CGFloat)
    case press(LivePetAction, CGPoint)

    private enum Key: CodingKey { case wheel, press, x, y }

    func encode(to encoder: Encoder) throws {
        switch self {
        case let .action(action):
            var container = encoder.singleValueContainer()
            try container.encode(action)
        case let .press(side, point):
            var container = encoder.container(keyedBy: Key.self)
            try container.encode(side, forKey: .press)
            try container.encode(point.x, forKey: .x)
            try container.encode(point.y, forKey: .y)
        case let .wheel(delta):
            var container = encoder.container(keyedBy: Key.self)
            try container.encode(delta, forKey: .wheel)
        }
    }
}

struct LivePetFrame: Encodable {
    let x: CGFloat
    let y: CGFloat
    let width: CGFloat
    let height: CGFloat
    let size: CGFloat
    let coat: String
    let buttons: Int
    let events: [LivePetEvent]
    let marker: Bool
    let centerX: CGFloat
    let centerY: CGFloat
    let nativeAnchor = true
    var protocolVersion = 3
    var settings = LivePetSettings()
    var edgeX: Int?
    var edgeY: Int?
}

struct LivePetResult {
    let sound: PetSound?
    let woke: Bool
    let anchor: CGPoint?
    let markerOpacity: CGFloat
    let state: String?

    init?(_ response: String) {
        let fields = response.split(separator: "|", omittingEmptySubsequences: false)
        guard fields.count == 4 || fields.count == 5, let opacity = Double(fields[3]), (0...1).contains(opacity) else {
            return nil
        }
        if fields[1].isEmpty && fields[2].isEmpty {
            anchor = nil
        } else {
            guard let x = Double(fields[1]), let y = Double(fields[2]), x.isFinite, y.isFinite else {
                return nil
            }
            anchor = CGPoint(x: x, y: y)
        }
        sound = PetSound(rawValue: String(fields[0]))
        woke = fields[0] == "wake"
        markerOpacity = CGFloat(opacity)
        state = fields.count == 5 ? String(fields[4]) : nil
    }
}

final class LivePetRenderer: NSObject, WKNavigationDelegate {
    private enum State { case unloaded, loading, ready, failed }

    var onFailure: ((String) -> Void)?
    var onReady: (() -> Void)?
    private var webView: WKWebView?
    var view: WKWebView {
        if let webView { return webView }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.autoresizingMask = [.width, .height]
        view.isHidden = true
        view.setValue(false, forKey: "drawsBackground")
        if #available(macOS 12.0, *) { view.underPageBackgroundColor = .clear }
        view.navigationDelegate = self
        webView = view
        return view
    }
    private let page: URL?
    private let encoder = JSONEncoder()
    private var state = State.loading
    private var navigation: WKNavigation?
    private var pending: (id: UUID, started: TimeInterval)?
    private var loadStarted: TimeInterval = 0
    private var retryAt = Double.infinity
    private var retryDelay = 0.5
    private var session = 0
    private(set) var isDisplaying = false
    private(set) var needsFallback = false

    init(page: URL? = Bundle.main.url(forResource: "live", withExtension: "html")) {
        self.page = page
        super.init()
        load()
    }

    // Only explicit pause releases the page. Short menu and settings
    // interruptions keep the existing view and animation state warm.
    func unload() {
        suspend()
        state = .unloaded
        pending = nil
        navigation = nil
        needsFallback = false
        webView?.navigationDelegate = nil
        webView?.stopLoading()
        webView?.removeFromSuperview()
        webView = nil
    }

    func resume(in container: NSView) {
        guard state == .unloaded else { return }
        view.frame = container.bounds
        container.addSubview(view, positioned: .below, relativeTo: nil)
        load()
    }

    var acceptsFrames: Bool {
        let now = ProcessInfo.processInfo.systemUptime
        if state == .failed, now >= retryAt {
            load()
        } else if state == .loading, now - loadStarted > 5 {
            fail("страница не загрузилась за 5 секунд")
        } else if let pending, now - pending.started > 1 {
            fail("кадр не отрисовался за секунду")
        }
        return state == .ready
    }

    var hasPendingFrame: Bool { pending != nil }

    var status: String {
        if state == .unloaded { return "Выгружен" }
        if isDisplaying { return "WebKit" }
        if needsFallback { return "PNG · восстановление WebKit" }
        return state == .ready ? "WebKit готов" : "Подготовка WebKit"
    }

    func render(_ frame: LivePetFrame, didRender: @escaping (LivePetResult) -> Void) -> Bool {
        guard acceptsFrames, pending == nil else { return false }
        guard let data = try? encoder.encode(frame), let json = String(data: data, encoding: .utf8) else {
            fail("не удалось передать кадр")
            return false
        }
        let id = UUID()
        pending = (id, ProcessInfo.processInfo.systemUptime)
        let session = session
        view.evaluateJavaScript("window.renderPet(\(json))") { [weak self] result, error in
            guard let self, self.pending?.id == id else { return }
            self.pending = nil
            guard self.session == session else { return }
            guard error == nil, let response = result as? String, let frame = LivePetResult(response) else {
                self.fail(error?.localizedDescription ?? "некорректный ответ renderPet")
                return
            }
            self.isDisplaying = true
            self.needsFallback = false
            self.retryDelay = 0.5
            didRender(frame)
        }
        return true
    }

    func suspend() {
        session += 1
        isDisplaying = false
        webView?.isHidden = true
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url == page ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard state == .loading, navigation === self.navigation else { return }
        webView.evaluateJavaScript("typeof window.renderPet") { [weak self] result, error in
            guard let self, self.state == .loading, webView === self.webView, navigation === self.navigation else { return }
            if error == nil, result as? String == "function" {
                self.state = .ready
                self.onReady?()
            } else {
                self.fail(error?.localizedDescription ?? "функция renderPet недоступна")
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard navigation === self.navigation else { return }
        fail(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard navigation === self.navigation else { return }
        fail(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("процесс WebKit завершился")
    }

    private func load() {
        state = .loading
        loadStarted = ProcessInfo.processInfo.systemUptime
        guard let page else {
            fail("файл live.html отсутствует")
            return
        }
        navigation = view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    private func fail(_ message: String) {
        guard state != .failed else { return }
        state = .failed
        needsFallback = true
        retryAt = page == nil ? .infinity : ProcessInfo.processInfo.systemUptime + retryDelay
        retryDelay = min(retryDelay * 2, 30)
        pending = nil
        navigation = nil
        suspend()
        view.stopLoading()
        onFailure?(message)
    }
}
