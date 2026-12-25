import AppKit
import SwiftUI
import UniformTypeIdentifiers

final class SettingsModel: ObservableObject {
    enum Page: String, CaseIterable, Identifiable {
        case appearance = "Питомец"
        case sound = "Звук"
        case system = "Система"
        case about = "О приложении"
        var id: Self { self }
    }

    @Published var page: Page = .appearance
    @Published var preferences: PetPreferences
    @Published var startsAtLogin = false
    @Published var loginApproval = false
    @Published var shortcutError = ""
    @Published var updateStatus = ""
    @Published var log: [String] = []
    @Published var diagnostics = ""
    @Published var petIndex = 0
    let pets: [Pet]
    let canHideCursor: Bool

    var onPreferences: ((PetPreferences) -> Void)?
    var onPet: ((Int) -> Void)?
    var onLogin: ((Bool) -> Void)?
    var onUpdateCheck: (() -> Void)?
    var onExport: (() -> Void)?

    init(preferences: PetPreferences, pets: [Pet], canHideCursor: Bool) {
        self.preferences = preferences
        self.pets = pets
        self.canHideCursor = canHideCursor
    }

    func set(_ values: PetPreferences) {
        guard values != preferences else { return }
        preferences = values
        onPreferences?(values)
    }

    func change<Value>(_ key: WritableKeyPath<PetPreferences, Value>, to value: Value) {
        var values = preferences
        values[keyPath: key] = value
        set(values)
    }

    func record(_ message: String) {
        let timestamp = Date().formattedForLog
        log = Array((log + ["\(timestamp)  \(message)"]).suffix(150))
    }

    var report: String {
        "PetCursor \(Self.version)\n\(diagnostics)\n\n" + log.joined(separator: "\n") + "\n"
    }

    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.1.0"
}

private extension Date {
    var formattedForLog: String { ISO8601DateFormatter().string(from: self) }
}

final class SettingsWindow: NSWindowController, NSWindowDelegate {
    var onFocus: ((Bool) -> Void)?

    init(model: SettingsModel) {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 590, height: 555),
                              styleMask: [.titled, .closable, .resizable, .miniaturizable],
                              backing: .buffered, defer: false)
        super.init(window: window)
        window.title = "Настройки PetCursor"
        window.minSize = NSSize(width: 540, height: 430)
        window.isReleasedWhenClosed = false
        window.contentViewController = NSHostingController(rootView: SettingsView(model: model))
        window.setContentSize(NSSize(width: 610, height: 555))
        window.center()
        window.delegate = self
    }

    required init?(coder: NSCoder) { nil }

    func windowDidBecomeKey(_ notification: Notification) { onFocus?(true) }
    func windowDidResignKey(_ notification: Notification) { onFocus?(false) }
    func windowWillClose(_ notification: Notification) { onFocus?(false) }
}

private struct SettingsView: View {
    @ObservedObject var model: SettingsModel
    @State private var exclusion = ""

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Image(nsImage: NSApp.applicationIconImage)
                    .resizable().frame(width: 32, height: 32).accessibilityHidden(true)
                Picker("Раздел", selection: $model.page) {
                    ForEach(SettingsModel.Page.allCases) { page in Text(page.rawValue).tag(page) }
                }
                .pickerStyle(SegmentedPickerStyle())
                .labelsHidden()
            }.padding(18)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    switch model.page {
                    case .appearance: appearance
                    case .sound: sound
                    case .system: system
                    case .about: about
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
            }.id(model.page)
        }.frame(minWidth: 520, minHeight: 390)
    }

    private var appearance: some View {
        Group {
            Picker("Питомец", selection: Binding(get: { model.petIndex }, set: { model.onPet?($0) })) {
                ForEach(Array(model.pets.enumerated()), id: \.element.id) { index, pet in
                    Text(pet.title).tag(index)
                }
            }
            slider("Размер", \.size, 24...160, step: 1, suffix: " пт.")
            slider("Непрозрачность", \.opacity, 0.2...1, percent: true)
            Divider()
            Picker("Курсор", selection: value(\.cursorMode)) {
                ForEach(CursorMode.allCases) { mode in Text(mode.title).tag(mode) }
            }.disabled(!model.canHideCursor)
            help(model.canHideCursor
                 ? "Обычный режим оставляет системную стрелку. В динамическом режиме точка появляется, когда питомец отходит от указателя. В точном режиме точка видна постоянно."
                 : "Эта версия macOS поддерживает сопровождение системной стрелки.")
            Picker("Сон после бездействия", selection: value(\.sleepSeconds)) {
                ForEach([0.0, 10, 15, 30, 60, 120, 300, 600], id: \.self) { seconds in
                    Text(seconds == 0 ? "Никогда" : seconds < 60 ? "\(Int(seconds)) с" : "\(Int(seconds / 60)) мин")
                        .tag(seconds)
                }
            }
            slider("Чувствительность встряски", \.sensitivity, 0.5...2, step: 0.05, multiplier: true)
            slider("Скорость следования", \.speed, 0.5...2, step: 0.05, multiplier: true)
            slider("Дистанция следования", \.distance, 0.5...2, step: 0.05, multiplier: true)
            Toggle("Дополнительные реакции питомца", isOn: value(\.personality))
        }
    }

    private var sound: some View {
        Group {
            Toggle("Воспроизводить звуки", isOn: value(\.soundEnabled))
            Toggle("Ночной режим", isOn: value(\.nightMode))
            help("Ночной режим отключает все звуки питомца, пока ты его не выключишь.")
            Divider()
            slider("Общая громкость", \.volume, 0...1, percent: true)
            ForEach(SoundCategory.allCases) { category in categoryVolume(category) }
        }
    }

    private var system: some View {
        Group {
            Toggle("Запускать при входе в macOS", isOn: Binding(get: { model.startsAtLogin }, set: { model.onLogin?($0) }))
            if model.loginApproval {
                Button("Открыть объекты входа") {
                    if #available(macOS 13.0, *) { LoginItem.openApprovalSettings() }
                }
            }
            Toggle("Глобальная пауза по ⌃⌥⌘P", isOn: value(\.hotkeyEnabled))
            if !model.shortcutError.isEmpty { help(model.shortcutError) }
            Toggle("Энергосбережение", isOn: value(\.energySaving))
            help("В покое частота снижается автоматически. Энергосбережение ограничивает её до 60 кадр/с.")
            Toggle("Реакция на печать", isOn: value(\.typingEnabled))
            help("Питомец печатает лапами, когда меняется системный счётчик нажатий. Приложение не получает клавиши или текст. При защищённом вводе реакция отключена.")
            Divider()
            Text("Ставить на паузу").font(.headline)
            Toggle("В полноэкранных приложениях", isOn: value(\.pauseFullscreen))
            Toggle("В приложениях категории «Игры»", isOn: value(\.pauseGames))
            Toggle("В полноэкранных видеоплеерах", isOn: value(\.pauseVideo))
            Toggle("При зеркалировании экрана и в полноэкранных презентациях", isOn: value(\.pauseSharing))
            help("Демонстрацию внутри браузера и других приложений macOS может не показать. Для таких случаев можно добавить приложение в исключения или использовать паузу.")
            Divider()
            Text("Исключения приложений").font(.headline)
            ForEach(model.preferences.exclusions, id: \.self) { id in
                HStack {
                    Text(id).font(.system(.body, design: .monospaced))
                    Spacer()
                    Button("Удалить") {
                        model.change(\.exclusions, to: model.preferences.exclusions.filter { $0 != id })
                    }.accessibilityLabel("Удалить \(id)")
                }
            }
            HStack {
                TextField("Bundle ID", text: $exclusion, onCommit: addExclusion)
                Button("Добавить", action: addExclusion).disabled(exclusion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Button("Выбрать приложение…", action: chooseApp)
            }
        }
    }

    private var about: some View {
        Group {
            HStack(spacing: 12) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 56, height: 56)
                VStack(alignment: .leading) {
                    Text("PetCursor").font(.title)
                    Text("Версия \(SettingsModel.version)").foregroundColor(.secondary)
                }
            }
            Divider()
            help("Управление доступно через лапку в строке меню. Потяни мышь с зажатой кнопкой, чтобы дать питомцу игрушку. Для точных кликов выбери режим «Точный».")
            Text("Обновления").font(.headline)
            TextField("HTTPS-адрес манифеста", text: value(\.updateManifest))
            help("Если адрес пуст, выбери файл updates.json. Проверка запускается по кнопке.")
            Button("Проверить обновления…") { model.onUpdateCheck?() }
            if !model.updateStatus.isEmpty { help(model.updateStatus) }
            Divider()
            Text("Диагностика").font(.headline)
            Text(model.diagnostics).font(.system(.caption, design: .monospaced))
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack {
                Button("Скопировать журнал") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(model.report, forType: .string)
                }
                Button("Сохранить журнал…") { model.onExport?() }
            }
            if !model.log.isEmpty {
                Text(model.log.suffix(8).joined(separator: "\n")).font(.system(.caption, design: .monospaced))
                    .foregroundColor(.secondary)
            }
        }
    }

    private func categoryVolume(_ category: SoundCategory) -> some View {
        let muted = model.preferences.mutedSounds.contains(category)
        let level = model.preferences.soundLevels[category, default: 1]
        let enabled = Binding(get: { !muted }, set: { enabled in
            var categories = model.preferences.mutedSounds
            if enabled { categories.remove(category) }
            else { categories.insert(category) }
            model.change(\.mutedSounds, to: categories)
        })
        let volume = Binding(get: { level }, set: { volume in
            var levels = model.preferences.soundLevels
            levels[category] = volume
            model.change(\.soundLevels, to: levels)
        })
        return HStack {
            Toggle(category.title, isOn: enabled).frame(width: 190, alignment: .leading)
            Slider(value: volume, in: 0...1, step: 0.01)
                .accessibilityLabel("Громкость: \(category.title)").disabled(muted)
            Text("\(Int((level * 100).rounded()))%").font(.system(.body, design: .monospaced)).frame(width: 58, alignment: .trailing)
        }
    }

    private func value<T>(_ key: WritableKeyPath<PetPreferences, T>) -> Binding<T> {
        Binding(get: { model.preferences[keyPath: key] }, set: { model.change(key, to: $0) })
    }

    private func slider(_ title: String, _ key: WritableKeyPath<PetPreferences, Double>,
                        _ range: ClosedRange<Double>, step: Double = 0.01, suffix: String = "",
                        percent: Bool = false, multiplier: Bool = false) -> some View {
        let number = model.preferences[keyPath: key]
        let label = percent ? "\(Int((number * 100).rounded()))%"
            : multiplier ? String(format: "%.2g×", number) : "\(Int(number))\(suffix)"
        return HStack {
            Text(title).frame(width: 190, alignment: .leading)
            Slider(value: value(key), in: range, step: step).accessibilityLabel(title)
            Text(label).font(.system(.body, design: .monospaced)).frame(width: 58, alignment: .trailing)
        }
    }

    private func help(_ text: String) -> some View {
        Text(text).font(.caption).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
    }

    private func addExclusion() {
        let id = exclusion.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty, !model.preferences.exclusions.contains(id) else { return }
        model.change(\.exclusions, to: (model.preferences.exclusions + [id]).sorted())
        exclusion = ""
    }

    private func chooseApp() {
        let panel = NSOpenPanel()
        panel.title = "Выбери приложение для исключения"
        panel.allowedContentTypes = [.applicationBundle]
        panel.directoryURL = URL(fileURLWithPath: "/Applications", isDirectory: true)
        guard let parent = NSApp.keyWindow else { return }
        panel.beginSheetModal(for: parent) { response in
            guard response == .OK, let url = panel.url, let id = Bundle(url: url)?.bundleIdentifier else { return }
            exclusion = id
            addExclusion()
        }
    }
}
