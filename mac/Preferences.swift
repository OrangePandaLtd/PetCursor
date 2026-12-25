import AppKit
import Foundation

enum CursorMode: String, CaseIterable, Identifiable {
    case normal, dynamic, precise

    var id: Self { self }
    var title: String {
        switch self {
        case .normal: "Обычный"
        case .dynamic: "Динамический"
        case .precise: "Точный"
        }
    }
}

enum SoundCategory: String, CaseIterable, Identifiable {
    case voice, clicks, movement, shake, sleep

    var id: Self { self }
    var title: String {
        switch self {
        case .voice: "Голос"
        case .clicks: "Клики"
        case .movement: "Движение"
        case .shake: "Встряска"
        case .sleep: "Сон"
        }
    }
}

struct LivePetSettings: Encodable {
    var sleepSeconds: Double = 30
    var sensitivity: Double = 1
    var speed: Double = 1
    var distance: Double = 1
    var precise = false
    var reducedMotion = false
    var personality = true
}

struct PetPreferences: Equatable {
    static func migrateStoredPreferences(_ defaults: UserDefaults = .standard, currentDomain: String,
                                         legacyDomain: String = "local.catcursor.desktop") {
        let migratedKey = "legacyPreferencesImported"
        let current = defaults.persistentDomain(forName: currentDomain) ?? [:]
        guard current[migratedKey] == nil,
              let legacy = defaults.persistentDomain(forName: legacyDomain) else { return }
        var merged = legacy.merging(current) { _, value in value }
        merged[migratedKey] = true
        defaults.setPersistentDomain(merged, forName: currentDomain)
    }

    var size: Double
    var opacity: Double
    var soundEnabled: Bool
    var volume: Double
    var soundLevels: [SoundCategory: Double]
    var mutedSounds: Set<SoundCategory>
    var nightMode: Bool
    var sleepSeconds: Double
    var sensitivity: Double
    var speed: Double
    var distance: Double
    var cursorMode: CursorMode
    var hotkeyEnabled: Bool
    var energySaving: Bool
    var typingEnabled: Bool
    var personality: Bool
    var pauseFullscreen: Bool
    var pauseGames: Bool
    var pauseVideo: Bool
    var pauseSharing: Bool
    var exclusions: [String]
    var updateManifest: String

    init(defaults: UserDefaults) {
        let oldSizes = [48.0, 64.0, 96.0]
        let oldIndex = defaults.object(forKey: "sizeIndex") as? Int ?? 1
        let oldSize = oldSizes.indices.contains(oldIndex) ? oldSizes[oldIndex] : 64
        func number(_ key: String, _ fallback: Double, _ range: ClosedRange<Double>) -> Double {
            guard let value = defaults.object(forKey: key) as? Double, value.isFinite else { return fallback }
            return min(max(value, range.lowerBound), range.upperBound)
        }
        func bool(_ key: String, _ fallback: Bool = false) -> Bool {
            defaults.object(forKey: key) as? Bool ?? fallback
        }
        size = number("petSize", oldSize, 24...160)
        opacity = number("petOpacity", 1, 0.2...1)
        soundEnabled = bool("soundEnabled", true)
        volume = number("volume", 0.7, 0...1)
        soundLevels = Dictionary(uniqueKeysWithValues: SoundCategory.allCases.map { category in
            (category, number(category.rawValue + "Volume", 1, 0...1))
        })
        mutedSounds = Set((defaults.stringArray(forKey: "mutedSoundCategories") ?? []).compactMap(SoundCategory.init))
        nightMode = bool("nightMode")
        sleepSeconds = number("sleepSeconds", 30, 0...600)
        sensitivity = number("shakeSensitivity", 1, 0.5...2)
        speed = number("followSpeed", 1, 0.5...2)
        distance = number("followDistance", 1, 0.5...2)
        cursorMode = defaults.string(forKey: "cursorMode").flatMap(CursorMode.init)
            ?? (bool("hideCursor", true) ? .dynamic : .normal)
        hotkeyEnabled = bool("hotkeyEnabled")
        energySaving = bool("energySaving")
        typingEnabled = bool("typingEnabled")
        personality = bool("personality", true)
        pauseFullscreen = bool("pauseFullscreen")
        pauseGames = bool("pauseGames")
        pauseVideo = bool("pauseVideo")
        pauseSharing = bool("pauseSharing")
        exclusions = defaults.stringArray(forKey: "excludedApps") ?? []
        updateManifest = defaults.string(forKey: "updateManifest") ?? ""
    }

    func save(to defaults: UserDefaults) {
        let values: [String: Any] = [
            "petSize": size, "petOpacity": opacity, "soundEnabled": soundEnabled,
            "volume": volume, "mutedSoundCategories": mutedSounds.map(\.rawValue).sorted(),
            "nightMode": nightMode, "sleepSeconds": sleepSeconds,
            "shakeSensitivity": sensitivity, "followSpeed": speed, "followDistance": distance,
            "cursorMode": cursorMode.rawValue, "hotkeyEnabled": hotkeyEnabled,
            "energySaving": energySaving, "typingEnabled": typingEnabled, "personality": personality,
            "pauseFullscreen": pauseFullscreen, "pauseGames": pauseGames, "pauseVideo": pauseVideo,
            "pauseSharing": pauseSharing, "excludedApps": exclusions, "updateManifest": updateManifest,
        ]
        for (key, value) in values { defaults.set(value, forKey: key) }
        for (category, level) in soundLevels { defaults.set(level, forKey: category.rawValue + "Volume") }
    }

    func volume(for category: SoundCategory) -> Double {
        mutedSounds.contains(category) ? 0 : soundLevels[category, default: 1]
    }

    func liveSettings() -> LivePetSettings {
        LivePetSettings(sleepSeconds: sleepSeconds, sensitivity: sensitivity, speed: speed,
                        distance: distance, precise: cursorMode == .precise,
                        reducedMotion: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
                        personality: personality)
    }
}

struct Pet: Decodable {
    let id: String
    let title: String
    let animal: String
    let item: String
    let voice: String
    let fallback: String?

    var key: String { id }

    static func load(bundle: Bundle = .main) -> [Pet]? {
        guard let url = bundle.url(forResource: "pets", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let pets = try? JSONDecoder().decode([Pet].self, from: data),
              pets.count >= 3, Set(pets.map(\.id)).count == pets.count else { return nil }
        return pets
    }
}
