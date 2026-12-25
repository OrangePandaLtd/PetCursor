import AudioToolbox
import AVFoundation
import CoreAudio
import Foundation
import IOKit.hidsystem

protocol ReactionSoundPlayer: AnyObject {
    var currentTime: TimeInterval { get set }
    var volume: Float { get set }
    var isPlaying: Bool { get }
    func play() -> Bool
    func stop()
}

extension AVAudioPlayer: ReactionSoundPlayer {}

enum PetVoice: String, CaseIterable {
    case cat, dog, pug, dachshund, hamster, rabbit, redpanda, fennec, raccoon, otter

    init(character: String) {
        self = Self(rawValue: character) ?? .cat
    }

    func assetName(for sound: PetSound) -> String {
        switch sound {
        case .meow, .purr, .sleep:
            return self == .cat ? sound.rawValue : "\(rawValue)-\(sound.rawValue)"
        case .tapRight: return "tap-right"
        case .tapBoth: return "tap-both"
        case .tap, .fall, .roll:
            return sound.rawValue
        }
    }
}

final class ReactionAudio: NSObject, AVAudioPlayerDelegate {
    private static let enabledKey = "soundEnabled"
    private static let tapAssets = ["tap", "tap-right", "tap-both"]
    private let defaults: UserDefaults
    private let assetURLs: [String: URL]
    // Keep short taps ready for input. Other sounds hold a player only during playback.
    private let players: [String: ReactionSoundPlayer]
    private var lastPlayed: [String: Double] = [:]
    private var lastVariant: [String: String] = [:]
    private var clickBurst = 0
    private var lastClickInput = -Double.infinity
    private var pendingStops: [String: (player: ReactionSoundPlayer, task: DispatchWorkItem)] = [:]
    private var active: (sound: PetSound, asset: String, player: ReactionSoundPlayer)?
    private var preferences: PetPreferences
    private(set) var enabled: Bool

    convenience init(bundle: Bundle = .main, defaults: UserDefaults = .standard) {
        var assetURLs: [String: URL] = [:]
        for url in bundle.urls(forResourcesWithExtension: "wav", subdirectory: nil) ?? [] {
            assetURLs[url.deletingPathExtension().lastPathComponent] = url
        }
        var players: [String: ReactionSoundPlayer] = [:]
        for asset in Self.tapAssets {
            guard let url = assetURLs[asset] else { continue }
            players[asset] = try? AVAudioPlayer(contentsOf: url)
        }
        self.init(defaults: defaults, players: players, assetURLs: assetURLs)
    }

    init(defaults: UserDefaults, players: [String: ReactionSoundPlayer], assetURLs: [String: URL] = [:]) {
        self.defaults = defaults
        self.players = players
        self.assetURLs = assetURLs
        preferences = PetPreferences(defaults: defaults)
        enabled = preferences.soundEnabled
        super.init()
    }

    var loadedCount: Int { assetURLs.count + players.keys.filter { assetURLs[$0] == nil }.count }
    // The self-test opens every bundled sound without holding them all in memory.
    var loadedAssets: Set<String> {
        Set(players.keys).union(assetURLs.keys.filter { asset in
            autoreleasepool { makePlayer(for: asset) != nil }
        })
    }

    private func makePlayer(for asset: String) -> ReactionSoundPlayer? {
        if let player = players[asset] { return player }
        guard let url = assetURLs[asset] else { return nil }
        return try? AVAudioPlayer(contentsOf: url)
    }

    func configure(_ values: PetPreferences) {
        preferences = values
        enabled = preferences.soundEnabled
        if !enabled || preferences.nightMode {
            stop()
        } else if let active {
            active.player.volume = gain(for: active.sound)
        }
    }

    func setEnabled(_ enabled: Bool) {
        var values = preferences
        values.soundEnabled = enabled
        defaults.set(enabled, forKey: Self.enabledKey)
        configure(values)
    }

    func play(_ sound: PetSound, voice: PetVoice, now: Double) {
        var volume = gain(for: sound)
        guard enabled, !preferences.nightMode, volume > 0 else { return }
        if sound.category == .clicks {
            clickBurst = now - lastClickInput < 0.35 ? min(clickBurst + 1, 4) : 0
            lastClickInput = now
            volume *= 1 - 0.12 * Float(clickBurst)
        }
        let base = voice.assetName(for: sound)
        let category = sound.category == .clicks ? "tap" : base
        let cooldown = category == "tap" ? 0.14 : 0.85
        guard now - (lastPlayed[category] ?? -.infinity) >= cooldown else { return }
        if let active, active.sound == sound, active.player.isPlaying,
           (active.asset == base || active.asset.hasPrefix(base + "-")) { return }
        let candidates = sound == .meow ? [base, base + "-2", base + "-3"] : [base]
        var choices = candidates.filter { $0 != lastVariant[base] }.shuffled()
        if let last = lastVariant[base], candidates.contains(last) { choices.append(last) }
        if sound == .tapRight || sound == .tapBoth { choices.append("tap") }
        for asset in choices {
            guard let player = makePlayer(for: asset) else { continue }
            stopCurrent(fading: active?.sound == .sleep)
            if let pending = pendingStops.removeValue(forKey: asset) {
                pending.task.cancel()
                pending.player.stop()
            }
            player.volume = volume
            player.currentTime = 0
            (player as? AVAudioPlayer)?.delegate = self
            if player.play() {
                active = (sound, asset, player)
                lastPlayed[category] = now
                lastVariant[base] = asset
            }
            return
        }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        if active?.player === player { active = nil }
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        if active?.player === player { active = nil }
    }

    func stop(_ sound: PetSound? = nil) {
        if sound == nil {
            for pending in pendingStops.values {
                pending.task.cancel()
                pending.player.stop()
            }
            pendingStops.removeAll()
        }
        guard sound == nil || sound == active?.sound else { return }
        stopCurrent(fading: sound == .sleep)
    }

    private func gain(for sound: PetSound) -> Float {
        Float(preferences.volume * preferences.volume(for: sound.category))
    }

    private func stopCurrent(fading: Bool) {
        guard let active else { return }
        self.active = nil
        let player = active.player
        guard fading, let audioPlayer = player as? AVAudioPlayer, player.isPlaying else {
            player.stop()
            return
        }
        let duration = 0.18
        audioPlayer.setVolume(0, fadeDuration: duration)
        let asset = active.asset
        let task = DispatchWorkItem { [weak self] in
            self?.pendingStops.removeValue(forKey: asset)?.player.stop()
        }
        pendingStops[asset] = (player, task)
        DispatchQueue.main.asyncAfter(deadline: .now() + duration, execute: task)
    }
}

struct OutputVolume {
    let device: AudioDeviceID
    let volume: Float32?
    let muted: Bool?

    static func read() -> OutputVolume? {
        let main = kAudioObjectPropertyElementMain
        guard let device = readProperty(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultOutputDevice,
                                        kAudioObjectPropertyScopeGlobal, main, zero: AudioDeviceID(0)),
              device != AudioObjectID(kAudioObjectUnknown) else { return nil }
        let scope = kAudioDevicePropertyScopeOutput
        let virtualVolume = readProperty(device, kAudioHardwareServiceDeviceProperty_VirtualMainVolume,
                                         scope, main, zero: Float32(0))
        let mainVolume = virtualVolume ?? readProperty(device, kAudioDevicePropertyVolumeScalar,
                                                        scope, main, zero: Float32(0))
        let mainMute = readProperty(device, kAudioDevicePropertyMute, scope, main, zero: UInt32(0))
        let stereoVolume = mainVolume == nil ? [1, 2].compactMap {
            readProperty(device, kAudioDevicePropertyVolumeScalar, scope, $0, zero: Float32(0))
        } : []
        let stereoMute = mainMute == nil ? [1, 2].compactMap {
            readProperty(device, kAudioDevicePropertyMute, scope, $0, zero: UInt32(0))
        } : []
        let volume = mainVolume ?? (stereoVolume.isEmpty ? nil : stereoVolume.reduce(0, +) / Float32(stereoVolume.count))
        let muted = mainMute.map { $0 != 0 } ?? (stereoMute.isEmpty ? nil : stereoMute.allSatisfy { $0 != 0 })
        return OutputVolume(device: device, volume: volume, muted: muted)
    }

    private static func readProperty<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector,
                                        _ scope: AudioObjectPropertyScope, _ element: AudioObjectPropertyElement,
                                        zero: T) -> T? {
        var address = AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: element)
        guard AudioObjectHasProperty(object, &address) else { return nil }
        var value = zero
        var size = UInt32(MemoryLayout<T>.size)
        return withUnsafeMutableBytes(of: &value) { bytes in
            guard let data = bytes.baseAddress,
                  AudioObjectGetPropertyData(object, &address, 0, nil, &size, data) == noErr else { return nil }
            return bytes.loadUnaligned(as: T.self)
        }
    }
}

struct VolumeMonitor {
    private let read: () -> OutputVolume?
    private var previous: OutputVolume?
    private var nextSample = 0.0

    init(read: @escaping () -> OutputVolume? = OutputVolume.read) {
        self.read = read
    }

    var acceptsMediaKeyFallback: Bool {
        previous?.volume == nil && previous?.muted == nil
    }

    mutating func update(now: Double) -> Bool {
        guard now >= nextSample else { return false }
        nextSample = now + 0.15
        let current = read()
        defer { previous = current }
        guard let previous, let current, previous.device == current.device else { return false }
        if let old = previous.muted, let new = current.muted, old != new { return true }
        if let old = previous.volume, let new = current.volume, abs(old - new) >= 0.001 { return true }
        return false
    }
}

func isVolumeMediaKeyDown(subtype: Int16, data: Int) -> Bool {
    guard subtype == Int16(NX_SUBTYPE_AUX_CONTROL_BUTTONS),
          (data >> 8) & 0xFF == NX_KEYDOWN,
          data & 1 == 0 else { return false }
    let key = (data >> 16) & 0xFFFF
    return key == NX_KEYTYPE_SOUND_UP || key == NX_KEYTYPE_SOUND_DOWN || key == NX_KEYTYPE_MUTE
}
