import AppKit

private final class TestSoundPlayer: ReactionSoundPlayer {
    var currentTime: TimeInterval = 0
    var volume: Float = 1
    var isPlaying = false
    var plays = 0
    var stops = 0

    func play() -> Bool {
        plays += 1
        isPlaying = true
        return true
    }

    func stop() {
        stops += 1
        isPlaying = false
    }
}

func runSelfTest(atlases: [SpriteAtlas]) {
    func expect(_ condition: @autoclosure () -> Bool, _ description: String) {
        guard condition() else {
            FileHandle.standardError.write(Data("PetCursor test failed: \(description)\n".utf8))
            exit(EXIT_FAILURE)
        }
    }

    var attempts = 0
    let cursor = CursorVisibility(show: { _ in
        attempts += 1
        return attempts == 1 ? .failure : .success
    }, hide: { _ in .success }, isVisible: { false })
    cursor.setHidden(true)
    cursor.setHidden(false)
    expect(cursor.hidden, "failed restore keeps marker")
    cursor.setHidden(false)
    cursor.setHidden(false)
    expect(!cursor.hidden && attempts == 2, "retry restore once, then stop")

    var visible = true
    var cursorCalls: [String] = []
    let recoveringCursor = CursorVisibility(show: { _ in
        cursorCalls.append("show")
        visible = true
        return .success
    }, hide: { _ in
        cursorCalls.append("hide")
        visible = false
        return .success
    }, isVisible: { visible })
    recoveringCursor.setHidden(true)
    recoveringCursor.setHidden(true)
    expect(cursorCalls == ["hide"], "a hidden pointer keeps one hide request")
    visible = true
    recoveringCursor.setHidden(true)
    expect(!visible && cursorCalls == ["hide", "show", "hide"], "re-hide a pointer restored by the system")
    recoveringCursor.setHidden(false)
    recoveringCursor.setHidden(false)
    expect(visible && cursorCalls == ["hide", "show", "hide", "show"], "restore the renewed hide request once")

    let start = CGPoint(x: 100, y: 100)
    let compass: [(CGFloat, CGFloat)] = [
        (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1),
    ]
    let pawButtons = [(1, 9), (4, 17), (2, 21)]
    for (row, delta) in compass.enumerated() {
        var animation = SpriteAnimation()
        _ = animation.update(at: start, buttons: 0, now: 0)
        let end = CGPoint(x: start.x + delta.0 * 10, y: start.y + delta.1 * 10)
        let frame = animation.update(at: end, buttons: 0, now: 1.0 / 60)
        expect(frame.row == row && !frame.mirrored, "run direction \(row)")

        for (button, pawRow) in pawButtons {
            var click = animation
            let strike = click.update(at: end, buttons: button, now: 1.8)
            expect(strike.row == pawRow && strike.pawDirection == row && !strike.mirrored,
                   "button \(button) keeps last movement direction \(row)")
            let backward = CGPoint(x: end.x - delta.0 * 2, y: end.y - delta.1 * 2)
            let followThrough = click.update(at: backward, buttons: button, now: 1.9)
            expect(followThrough.row == pawRow && followThrough.pawDirection == row,
                   "pointer motion cannot turn a strike in progress")

            var betweenTicks = SpriteAnimation()
            _ = betweenTicks.update(at: start, buttons: 0, now: 0)
            betweenTicks.press(at: end, right: button == 2, both: button == 4, now: 0.01)
            betweenTicks.release(now: 0.015)
            let quickStrike = betweenTicks.update(at: end, buttons: 0, now: 0.02)
            expect(quickStrike.row == pawRow && quickStrike.pawDirection == row,
                   "button \(button) captures movement before the next timer update")
        }
    }

    var animation = SpriteAnimation()
    expect(animation.update(at: start, buttons: 0, now: 0).row == 8, "initial idle")
    let left = CGPoint(x: start.x - 1, y: start.y)
    let idleSince = 0.125
    expect(animation.update(at: left, buttons: 0, now: idleSince).row == 27, "left walk")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 2.99).row == 8, "idle until three seconds")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 3).row == 13, "sit at three seconds")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 14.99).row == 13, "sit until stretch")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 15).row == 14, "stretch at fifteen seconds")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 16).row == 13, "sit after one stretch cycle")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 27.99).row == 13, "sit until lie down")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 28).row == 18, "lie down at twenty-eight seconds")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 29.99).row == 18 && animation.startedSound == nil,
           "lying down does not start the sleep sound")
    expect(animation.update(at: left, buttons: 0, now: idleSince + 30).row == 10, "sleep at thirty seconds")
    expect(animation.startedSound == .sleep, "sleep sound starts once")
    _ = animation.update(at: left, buttons: 0, now: idleSince + 30.01)
    expect(animation.startedSound == nil, "sleep sound does not loop")
    let wokeAt = idleSince + 30.02
    expect(animation.update(at: start, buttons: 0, now: wokeAt).row == 19, "wake")
    animation.press(at: start, right: false, now: wokeAt + 0.1)
    expect(animation.update(at: start, buttons: 0, now: wokeAt + 0.11).row == 9, "quick left click")
    expect(animation.startedSound == .tap, "left paw sound")
    expect(animation.update(at: start, buttons: 2, now: wokeAt + 1).row == 21, "right click")
    let dragged = CGPoint(x: 120, y: 100)
    expect(animation.update(at: dragged, buttons: 2, now: wokeAt + 1.02).row == 11, "drag start")
    expect(animation.update(at: dragged, buttons: 2, now: wokeAt + 2).row == 11, "drag hold")
    expect(animation.update(at: dragged, buttons: 0, now: wokeAt + 2.1).row == 8, "drag end")

    expect(animation.update(at: dragged, buttons: 4, now: wokeAt + 3).row == 17, "middle click")
    _ = animation.update(at: dragged, buttons: 0, now: wokeAt + 4)
    animation.scroll(now: wokeAt + 4.1)
    expect(animation.update(at: dragged, buttons: 0, now: wokeAt + 4.2).row == 12, "scroll")
    expect(animation.startedSound == .roll, "scroll sound")

    var shaking = SpriteAnimation()
    _ = shaking.update(at: start, buttons: 0, now: 0)
    _ = shaking.update(at: dragged, buttons: 0, now: 0.05)
    _ = shaking.update(at: start, buttons: 0, now: 0.1)
    _ = shaking.update(at: dragged, buttons: 0, now: 0.15)
    expect(shaking.update(at: start, buttons: 0, now: 0.2).row == 16, "gentle shake to purr")
    expect(shaking.startedSound == .purr, "purr sound")

    var hardShake = SpriteAnimation()
    let farther = CGPoint(x: 140, y: 100)
    _ = hardShake.update(at: start, buttons: 0, now: 0)
    _ = hardShake.update(at: farther, buttons: 0, now: 0.05)
    _ = hardShake.update(at: start, buttons: 0, now: 0.1)
    _ = hardShake.update(at: farther, buttons: 0, now: 0.15)
    expect(hardShake.update(at: start, buttons: 0, now: 0.2).row == 20, "hard shake to spin and fall")
    expect(hardShake.startedSound == .fall, "fall sound")

    var loading = SpriteAnimation()
    let stationaryStrike = loading.update(at: start, buttons: 1, now: 0)
    expect(stationaryStrike.row == 9 && stationaryStrike.pawDirection == 2,
           "a click before any movement strikes down")
    let held = loading.update(at: start, buttons: 1, now: 0.81)
    expect(held.row == 22 && held.pawDirection == nil, "stationary hold starts loading")
    expect(loading.update(at: start, buttons: 0, now: 0.9).row == 8, "release exits loading")
    loading.volumeChanged(now: 1)
    expect(loading.update(at: start, buttons: 0, now: 1).row == 15, "volume change starts meow")
    expect(loading.startedSound == .meow, "meow sound")
    loading.volumeChanged(now: 1.25)
    expect(loading.update(at: start, buttons: 0, now: 2.05).row != 15
           && loading.startedSound != .meow, "volume changes during meow do not queue a second meow")

    var output: OutputVolume? = OutputVolume(device: 1, volume: 0.5, muted: false)
    var volume = VolumeMonitor { output }
    expect(!volume.update(now: 0), "establish system volume baseline")
    expect(!volume.acceptsMediaKeyFallback, "CoreAudio takes precedence over media keys")
    output = OutputVolume(device: 1, volume: 0.55, muted: false)
    expect(!volume.update(now: 0.01), "sample interval")
    expect(volume.update(now: 0.16), "volume level change")
    output = OutputVolume(device: 2, volume: 0.7, muted: false)
    expect(!volume.update(now: 0.32), "output device change alone does not meow")
    output = OutputVolume(device: 2, volume: 0.7, muted: true)
    expect(volume.update(now: 0.48), "system mute change")
    output = nil
    expect(!volume.update(now: 0.64), "no audio device")
    expect(volume.acceptsMediaKeyFallback, "media keys available when there are no volume controls")
    for key in [0, 1, 7] {
        expect(isVolumeMediaKeyDown(subtype: 8, data: (key << 16) | 0xA00), "volume key \(key) down")
        expect(!isVolumeMediaKeyDown(subtype: 8, data: (key << 16) | 0xB00), "release ignored")
        expect(!isVolumeMediaKeyDown(subtype: 8, data: (key << 16) | 0xA01), "auto-repeat ignored")
    }
    expect(!isVolumeMediaKeyDown(subtype: 8, data: (16 << 16) | 0xA00), "play and pause ignored")
    expect(!isVolumeMediaKeyDown(subtype: 0, data: 0xA00), "unrelated system event ignored")

    var typingActivity = TypingActivity()
    expect(!typingActivity.sample(now: 0, count: 123), "ignore activity before launch")
    expect(typingActivity.sample(now: 1, count: 124), "first key starts typing")
    expect(!typingActivity.sample(now: 2, count: 124), "no repeat when idle")
    typingActivity.reset()
    expect(!typingActivity.sample(now: 3, count: 131), "ignore activity during pause")

    expect(typingActivity.poll(enabled: true, now: 3.1, secure: { true }, count: { fatalError("secure input sampled") }) == .cancel,
           "cancel pending keyboard when protected input begins")
    expect(typingActivity.poll(enabled: false, now: 3.2, count: { fatalError("disabled input sampled") }) == .none,
           "typing disabled")
    expect(typingActivity.poll(enabled: true, now: 3.3, secure: { false }, count: { 131 }) == .none, "resume without stale presses")

    let suite = "local.petcursor.self-test.\(UUID().uuidString)"
    guard let isolatedDefaults = UserDefaults(suiteName: suite) else { exit(EXIT_FAILURE) }
    defer { isolatedDefaults.removePersistentDomain(forName: suite) }
    let legacySuite = suite + ".legacy"
    defer { isolatedDefaults.removePersistentDomain(forName: legacySuite) }
    isolatedDefaults.setPersistentDomain(["petSize": 120.0, "petID": "hamster", "cursorMode": "precise",
                                          "volume": 0.4, "mutedSoundCategories": ["voice"],
                                          "updateManifest": "https://example.com/updates.json"], forName: legacySuite)
    isolatedDefaults.set(0.6, forKey: "volume")
    PetPreferences.migrateStoredPreferences(isolatedDefaults, currentDomain: suite, legacyDomain: legacySuite)
    let imported = PetPreferences(defaults: isolatedDefaults)
    expect(imported.size == 120 && imported.cursorMode == .precise && imported.volume == 0.6
           && imported.volume(for: .voice) == 0 && imported.updateManifest == "https://example.com/updates.json"
           && isolatedDefaults.string(forKey: "petID") == "hamster", "import preferences into the new bundle domain")
    isolatedDefaults.removeObject(forKey: "cursorMode")
    PetPreferences.migrateStoredPreferences(isolatedDefaults, currentDomain: suite, legacyDomain: legacySuite)
    expect(isolatedDefaults.object(forKey: "cursorMode") == nil, "apply the bundle migration once")
    isolatedDefaults.removePersistentDomain(forName: suite)

    let bundledAudio = ReactionAudio(defaults: isolatedDefaults)
    let availableSounds = bundledAudio.loadedAssets
    for voice in PetVoice.allCases {
        let meow = voice.assetName(for: .meow)
        let reactions = PetSound.allCases.map { voice.assetName(for: $0) } + [meow + "-2", meow + "-3"]
        expect(Set(reactions).isSubset(of: availableSounds), "all reactions and voice variants open for \(voice.rawValue)")
    }
    for character in PetCursorApp.characters {
        let voice = PetVoice(character: character.voice)
        expect(voice.rawValue == character.voice, "unknown voice for \(character.title)")
        let prefix = character.voice == "cat" ? "" : character.voice + "-"
        for sound in [PetSound.meow, .purr, .sleep] {
            expect(voice.assetName(for: sound) == prefix + sound.rawValue, "\(character.title) uses its own \(sound)")
        }
        for sound in [PetSound.tap, .roll, .fall] {
            expect(voice.assetName(for: sound) == sound.rawValue, "\(character.title) uses the common \(sound)")
        }
    }
    isolatedDefaults.set(2, forKey: "sizeIndex")
    isolatedDefaults.set(false, forKey: "hideCursor")
    var migrated = PetPreferences(defaults: isolatedDefaults)
    expect(migrated.size == 96 && migrated.cursorMode == .normal && !migrated.typingEnabled,
           "legacy size and cursor settings migrate and typing stays disabled")
    migrated.cursorMode = .precise
    migrated.size = 120
    migrated.sleepSeconds = 0
    migrated.nightMode = true
    migrated.soundLevels[.clicks] = 0.4
    migrated.mutedSounds.insert(.shake)
    migrated.save(to: isolatedDefaults)
    let saved = PetPreferences(defaults: isolatedDefaults)
    expect(saved == migrated && saved.liveSettings().precise && saved.volume(for: .shake) == 0,
           "persist size, cursor mode, sleep, night mode and category audio")
    expect(FrameCadence.rate(state: "idle", recentlyActive: false, displayRate: 120, energySaving: false, lowPower: false) == 24 &&
           FrameCadence.rate(state: "sit", recentlyActive: false, displayRate: 120, energySaving: false, lowPower: false) == 15 &&
           FrameCadence.rate(state: "sleep", recentlyActive: false, displayRate: 120, energySaving: false, lowPower: false) == 10 &&
           FrameCadence.rate(state: "sleep", recentlyActive: true, displayRate: 144, energySaving: false, lowPower: false) == 120 &&
           FrameCadence.rate(state: "run", recentlyActive: true, displayRate: 120, energySaving: true, lowPower: false) == 60,
           "render cadence adapts to motion, power, screen and live pose")
    var afterClick = SpriteAnimation()
    _ = afterClick.update(at: .zero, buttons: 0, now: 1)
    afterClick.press(at: .zero, right: false, now: 1.1)
    afterClick.release(now: 1.11)
    afterClick.typing(now: 1.15)
    _ = afterClick.update(at: .zero, buttons: 0, now: 1.55)
    expect(afterClick.pose == .loading, "typing survives short fallback click")
    afterClick.cancelTyping()
    _ = afterClick.update(at: .zero, buttons: 0, now: 1.56)
    expect(afterClick.pose != .loading, "protected input clears fallback typing")

    var fallbackTyping = SpriteAnimation()
    _ = fallbackTyping.update(at: .zero, buttons: 0, now: 1)
    expect(!fallbackTyping.showsDynamicMarker, "dynamic cursor stays out of an idle fallback sprite")
    fallbackTyping.typing(now: 1.1)
    _ = fallbackTyping.update(at: .zero, buttons: 0, now: 1.1)
    expect(fallbackTyping.pose == .loading && fallbackTyping.startedSound == nil,
           "typing produces a silent fallback reaction")
    _ = fallbackTyping.update(at: .zero, buttons: 0, now: 2)
    _ = fallbackTyping.update(at: CGPoint(x: 20, y: 0), buttons: 0, now: 2.02)
    expect(fallbackTyping.showsDynamicMarker, "dynamic cursor appears during fast fallback movement")
    var measurements = RenderMeasurements()
    measurements.record(now: 10, duration: 0.002, renderer: "WebKit", state: "idle")
    measurements.record(now: 10.5, duration: 0.004, renderer: "WebKit", state: "sit")
    measurements.record(now: 11, duration: 0.006, renderer: "WebKit", state: "sleep")
    measurements.resetWindow()
    expect(measurements.latest.map { abs($0.framesPerSecond - 3) < 0.1 && $0.milliseconds == 4 && $0.state == "sleep" } == true,
           "retain measured frame timing and pet pose after pausing")
    let model = SettingsModel(preferences: saved, pets: PetCursorApp.characters, canHideCursor: true)
    let settingsWindow = SettingsWindow(model: model)
    expect(settingsWindow.window?.contentViewController != nil && settingsWindow.window?.title == "Настройки PetCursor",
           "construct the ordinary settings window with persisted settings")
    model.onPreferences = { $0.save(to: isolatedDefaults) }
    model.change(\.size, to: 132)
    expect(PetPreferences(defaults: isolatedDefaults).size == 132, "persist a change through the settings controller")
    expect(Bundle.main.url(forResource: "AppIcon", withExtension: "icns").flatMap(NSImage.init(contentsOf:)) != nil,
           "load the bundled app icon")
    let newRelease = try? ReleaseManifest.read(Data(#"{"version":"1.10.0","url":"https://example.com/release"}"#.utf8))
    expect(newRelease?.isNewer(than: "1.2.9") == true && newRelease?.isNewer(than: "1.10") == false,
           "compare update versions numerically")
    expect((try? ReleaseManifest.read(Data(#"{"version":"2.0","url":"http://example.com/"}"#.utf8))) == nil,
           "reject an insecure update URL")
    isolatedDefaults.removePersistentDomain(forName: suite)

    let tapPlayer = TestSoundPlayer()
    let meowPlayer = TestSoundPlayer()
    let dogPlayer = TestSoundPlayer()
    let sleepingDog = TestSoundPlayer()
    let players = ["tap": tapPlayer, "meow": meowPlayer, "dog-meow": dogPlayer, "dog-sleep": sleepingDog]
    let audio = ReactionAudio(defaults: isolatedDefaults, players: players)
    expect(audio.enabled, "audio starts enabled by default")
    audio.play(.tap, voice: .dog, now: 1)
    expect(tapPlayer.plays == 1 && tapPlayer.isPlaying, "connected tap playback")
    audio.play(.tap, voice: .cat, now: 1.01)
    expect(tapPlayer.plays == 1, "rapid taps do not overlap")
    audio.setEnabled(false)
    expect(tapPlayer.stops == 1 && !tapPlayer.isPlaying, "turning off output stops the active sound")
    audio.play(.meow, voice: .cat, now: 2)
    expect(meowPlayer.plays == 0, "muting blocks new sounds")
    guard let reloadedDefaults = UserDefaults(suiteName: suite) else { exit(EXIT_FAILURE) }
    let restartedAudio = ReactionAudio(defaults: reloadedDefaults, players: players)
    expect(!restartedAudio.enabled, "mute preference survives restart")
    restartedAudio.setEnabled(true)
    restartedAudio.play(.meow, voice: .cat, now: 2)
    expect(meowPlayer.plays == 1 && meowPlayer.isPlaying, "enabling restores playback")
    restartedAudio.play(.meow, voice: .dog, now: 2.01)
    expect(!meowPlayer.isPlaying && dogPlayer.isPlaying, "changing the voice stops the previous sound")
    restartedAudio.stop(.sleep)
    expect(dogPlayer.isPlaying, "waking does not interrupt the current reaction")
    restartedAudio.play(.sleep, voice: .dog, now: 32.01)
    expect(!dogPlayer.isPlaying && sleepingDog.isPlaying, "sleep uses the selected voice")
    restartedAudio.stop(.sleep)
    expect(!sleepingDog.isPlaying && sleepingDog.stops == 1, "waking stops the sleep sound")
    restartedAudio.stop()
    let rightClick = TestSoundPlayer()
    let burstAudio = ReactionAudio(defaults: isolatedDefaults, players: ["tap": tapPlayer, "tap-right": rightClick])
    burstAudio.play(.tap, voice: .cat, now: 40)
    let initialClickVolume = tapPlayer.volume
    burstAudio.play(.tapRight, voice: .cat, now: 40.2)
    expect(rightClick.isPlaying && rightClick.volume < initialClickVolume, "clicks soften during a series")
    burstAudio.stop()

    let variants = (0..<3).map { _ in TestSoundPlayer() }
    let variantAudio = ReactionAudio(defaults: isolatedDefaults,
                                     players: ["meow": variants[0], "meow-2": variants[1], "meow-3": variants[2]])
    var lastVariant: Int?
    for time in 1...12 {
        variantAudio.play(.meow, voice: .cat, now: Double(time))
        let index = variants.firstIndex { $0.isPlaying }
        expect(index != nil && index != lastVariant, "a voice never repeats the preceding variant")
        lastVariant = index
        variantAudio.stop()
    }
    var muted = PetPreferences(defaults: isolatedDefaults)
    muted.mutedSounds = [.clicks]
    restartedAudio.configure(muted)
    restartedAudio.play(.tap, voice: .cat, now: 34)
    expect(tapPlayer.plays == 2, "click sound can be muted independently")
    muted.nightMode = true
    restartedAudio.configure(muted)
    restartedAudio.play(.meow, voice: .cat, now: 34)
    expect(meowPlayer.plays == 1, "night mode mutes voice reactions")

    for atlas in atlases {
        let last = atlas.sprite(for: CatFrame(row: atlas.rows - 1, column: 7, mirrored: false))
        expect(last.image.width == 64 && last.image.height == 64 && last.rotation == 0, "atlas crop")
        let rotationSteps: [CGFloat] = [2, 1, 0, -1, -2, -3, -4, -5]
        for (direction, rotationStep) in rotationSteps.enumerated() {
            for (index, button) in pawButtons.enumerated() {
                let attack = atlas.sprite(for: CatFrame(row: button.1, column: 2, mirrored: false,
                                                        pawDirection: direction))
                let directionRow = SpriteAtlas.baseRows + direction * 3 + index
                let expectedRow = atlas.rows == SpriteAtlas.directionalRows ? directionRow : button.1
                let expected = atlas.sprite(for: CatFrame(row: expectedRow, column: 2, mirrored: false))
                let rotation = atlas.rows == SpriteAtlas.baseRows ? rotationStep * .pi / 4 : 0
                expect(attack.image === expected.image && abs(attack.rotation - rotation) < 0.0001,
                       "atlas strike row for direction \(direction), button \(button.0)")
            }
        }
    }
    let window = OverlayWindow(view: SpriteView(atlas: atlases[0]))
    expect(window.ignoresMouseEvents && !window.canBecomeKey && !window.isOpaque,
           "non-interactive transparent overlay")
    expect(window.level.rawValue > NSWindow.Level.statusBar.rawValue, "overlay draws above the menu bar")
    let screen = CGRect(x: -100, y: 50, width: 640, height: 480)
    expect(OverlayWindow.containsPointer(CGPoint(x: 50, y: screen.maxY), in: screen), "pointer on top screen edge")
    expect(!OverlayWindow.containsPointer(CGPoint(x: 50, y: screen.maxY + 1), in: screen), "pointer in screen gap")
    let markerWindow = OverlayWindow(view: PointerMarkerView(), side: 18)
    markerWindow.place(at: CGPoint(x: -50.4, y: 100.4), side: 18, scale: 2)
    expect(markerWindow.ignoresMouseEvents && markerWindow.frame.size == CGSize(width: 18, height: 18) &&
           abs(markerWindow.frame.midX + 50.4) < 1 && abs(markerWindow.frame.midY - 100.4) < 1,
           "separate marker is non-interactive and centered on the pointer at Retina scale: \(markerWindow.frame)")
    expect(LivePetResult("fall|-80|20|0.5")?.anchor == CGPoint(x: -80, y: 20), "read desktop anchor")
    expect(LivePetResult("|||0")?.anchor == nil, "ordinary frame has no anchor")
    let wakeResult = LivePetResult("wake|||0")
    expect(wakeResult?.woke == true && wakeResult?.sound == nil, "read a wake signal without playing a new sound")
    expect(LivePetResult("|10||0") == nil && LivePetResult("|10|inf|0.5") == nil &&
           LivePetResult("|10|20|1.5") == nil, "reject malformed native frame results")

    func wait(for condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(5)
        while !condition(), Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.01))
        }
        return condition()
    }

    // Exercise WindowServer ordering with transparent stand-ins. Bring the
    // simulated player and menu forward last, as when the user opens them.
    func checkOverlayOrder() {
        let player = NSPanel(contentRect: NSScreen.main?.frame ?? screen, styleMask: [.borderless,.nonactivatingPanel], backing: .buffered, defer: false)
        let menu = NSPanel(contentRect: NSRect(x: 40,y: 40,width: 160,height: 120), styleMask: [.borderless,.nonactivatingPanel], backing: .buffered, defer: false)
        player.level = .popUpMenu
        menu.level = .popUpMenu
        let panels = [markerWindow, window, player, menu]
        defer { panels.forEach { $0.orderOut(nil) } }
        for panel in panels {
            panel.ignoresMouseEvents = true
            panel.isOpaque = false
            panel.hasShadow = false
            panel.backgroundColor = .clear
            panel.alphaValue = 0.01
            panel.setFrameOrigin(NSScreen.main?.frame.origin ?? .zero)
            panel.orderFrontRegardless()
        }
        let ids = panels.map { $0.windowNumber }
        let ordered = wait {
            let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [[String:Any]] ?? []
            let order = info.compactMap { $0[kCGWindowNumber as String] as? Int }.filter(ids.contains)
            return order.count == ids.count && order.prefix(2).elementsEqual(ids.prefix(2))
        }
        expect(ordered, "marker and pet above video and popup menu")
        for panel in [markerWindow, window] {
            expect(panel.collectionBehavior.contains([.canJoinAllSpaces, .fullScreenAuxiliary]), "fullscreen support")
            if #available(macOS 13.0, *) { expect(panel.collectionBehavior.contains(.canJoinAllApplications), "join other apps") }
        }
    }
    checkOverlayOrder()

    let live = LivePetRenderer()
    let liveWindow = OverlayWindow(view: live.view)
    liveWindow.setFrame(CGRect(x: -4096, y: -4096, width: 384, height: 384), display: false)
    defer { liveWindow.orderOut(nil) }
    expect(wait { live.acceptsFrames }, "WebKit loads the bundled live renderer")
    expect(live.view.value(forKey: "drawsBackground") as? Bool == false,
           "WebKit uses a transparent backing")

    func render(_ events: [LivePetEvent] = [], marker: Bool = false, x: CGFloat = -40,
                centerX: CGFloat? = nil, coat: String = "black",
                settings: LivePetSettings = LivePetSettings(), protocolVersion: Int = 2) -> LivePetResult? {
        var result: LivePetResult?
        let frame = LivePetFrame(x: x, y: -100, width: 384, height: 384, size: 64,
                                 coat: coat, buttons: 0, events: events, marker: marker,
                                 centerX: centerX ?? x, centerY: -100, protocolVersion: protocolVersion, settings: settings)
        expect(live.render(frame) { frame in
            result = frame
        }, "submit frame to live renderer")
        expect(wait { result != nil }, "live renderer returns a frame result")
        return result
    }

    let firstFrame = render([.action(.reset)], marker: true)
    expect(firstFrame?.sound == nil && firstFrame?.anchor == nil && firstFrame?.state == "idle" && live.isDisplaying,
           "render the first live frame")
    live.view.isHidden = false
    liveWindow.orderFrontRegardless()
    RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    _ = render(marker: true, x: 600)
    let checkCanvas = """
        (() => {
            const canvas = document.querySelector('canvas');
            const width = canvas.width, height = canvas.height;
            const ctx = canvas.getContext('2d');
            const pixels = ctx.getImageData(0, 0, width, height).data;
            let painted = 0;
            for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) painted++;
            const center = ctx.getImageData(width / 2, height / 2, 1, 1).data;
            return width === Math.round(384 * devicePixelRatio) && width === height &&
                pixels[3] === 0 && center[3] > 0 && painted > 100 && painted < width * height / 4;
        })()
        """
    var canvasPassed: Bool?
    live.view.evaluateJavaScript(checkCanvas) { result, _ in canvasPassed = result as? Bool ?? false }
    expect(wait { canvasPassed != nil } && canvasPassed == true, "canvas paints the cat and marker on transparent pixels")

    for character in PetCursorApp.characters {
        _ = render(coat: character.key)
        var activeCoat: String?
        live.view.evaluateJavaScript("PetRenderer.coat") { result, _ in activeCoat = result as? String ?? "" }
        expect(wait { activeCoat != nil } && activeCoat == character.key, "render \(character.title) in WebKit")
    }

    _ = render([.action(.reset)], coat: "hamster")
    expect(typingActivity.poll(enabled: true, now: 4, secure: { false }, count: { 132 }) == .typing, "resume keyboard activity")
    for _ in 0..<6 {
        let response = render([.action(.typing)], coat: "hamster")
        expect(response?.state == "typing" && response?.sound == nil, "hamster types silently")
        RunLoop.current.run(until: Date().addingTimeInterval(0.06))
    }
    var keyboardVisible: Bool?
    live.view.evaluateJavaScript("""
        (() => {
            const c = document.querySelector('canvas');
            const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i] === 131 && data[i+1] === 219 && data[i+2] === 204) return true;
            }
            return false;
        })()
        """) { result, _ in keyboardVisible = result as? Bool ?? false }
    expect(wait { keyboardVisible != nil } && keyboardVisible == true, "visible keyboard space bar")

    expect(render([.action(.cancelTyping)], coat: "hamster")?.state != "typing", "protected input clears keyboard")

    func sounds(after events: [LivePetEvent], for seconds: TimeInterval) -> [PetSound] {
        var sounds = [render(events)?.sound].compactMap { $0 }
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(1.0 / 60))
            if let sound = render()?.sound { sounds.append(sound) }
        }
        return sounds
    }

    expect(sounds(after: [.action(.reset), .press(.left, CGPoint(x: -40, y: -100)), .action(.up)], for: 0.8) == [.tap],
           "a click between two frames produces one live tap")
    expect(sounds(after: [.action(.reset), .press(.right, CGPoint(x: -40, y: -100)), .action(.up)], for: 0.8) == [.tapRight],
           "the native protocol distinguishes a right click")
    expect(sounds(after: [.action(.reset), .wheel(250)], for: 0.6) == [.roll],
           "a wheel delta produces one live roll")
    expect(render([.action(.reset), .action(.volume)])?.sound == .meow,
           "a volume change produces a live meow")

    expect(render([.action(.reset)], protocolVersion: 1)?.state == nil,
           "previous native protocol still receives the four-field result")
    var sleepClockInstalled = false
    live.view.evaluateJavaScript("let sleepTestTime = 0; performance.now = () => (sleepTestTime += 250); true") { result, _ in
        sleepClockInstalled = result as? Bool == true
    }
    expect(wait { sleepClockInstalled }, "install deterministic time for sleep and idle")
    let neverSleep = LivePetSettings(sleepSeconds: 0, personality: false)
    _ = render([.action(.reset)], settings: neverSleep)
    var restingState: String?
    for _ in 0..<55 { restingState = render(settings: neverSleep)?.state }
    expect(restingState == "sit", "WebKit sits without sleeping when the timer is disabled")
    let quickSleep = LivePetSettings(sleepSeconds: 10, personality: false)
    _ = render([.action(.reset)], settings: quickSleep)
    for _ in 0..<55 { restingState = render(settings: quickSleep)?.state }
    expect(restingState == "sleep", "WebKit follows the configured sleep timer")

    var clockInstalled = false
    live.view.evaluateJavaScript("let testTime = 0; performance.now = () => (testTime += 15); true") { result, _ in
        clockInstalled = result as? Bool == true
    }
    expect(wait { clockInstalled }, "install deterministic time for the shake")
    var fallAnchor: CGPoint?
    for tick in 0..<28 {
        let offset = (tick / 5).isMultiple(of: 2) ? tick % 5 : 5 - tick % 5
        let pointer = CGFloat(-500 + offset * 24)
        let frame = render(tick == 0 ? [.action(.reset)] : [], marker: true, x: pointer,
                           centerX: fallAnchor?.x ?? pointer)
        if frame?.sound == .fall { fallAnchor = frame?.anchor }
    }
    expect(fallAnchor != nil, "real shake returns a native fall anchor in WebKit")
    for pointer in [CGFloat(-600), -900, -1200] {
        let frame = render(marker: true, x: pointer, centerX: fallAnchor?.x)
        expect(frame?.anchor == fallAnchor && (frame?.markerOpacity ?? 0) > 0,
               "window anchor stays fixed and the detached marker is visible")
    }
    let resetFrame = render([.action(.reset)], marker: true, x: -1200)
    expect(resetFrame?.anchor == nil && resetFrame?.markerOpacity == 0, "reset drops the anchor and marker")
    let host = NSView(frame: liveWindow.contentView!.bounds)
    liveWindow.contentView = host
    live.unload()
    expect(!live.acceptsFrames && !live.isDisplaying && !live.hasPendingFrame, "pause unloads WebKit")
    live.resume(in: host)
    expect(wait { live.acceptsFrames } && live.view.superview === host, "resume rebuilds the renderer")
    expect(render([.action(.reset)]) != nil, "first frame after pause")
    live.suspend()
    expect(!live.isDisplaying && live.view.isHidden, "suspending hides the live renderer")
    var restored = false
    live.onFailure = { _ in restored = true }
    live.webViewWebContentProcessDidTerminate(live.view)
    expect(restored && live.needsFallback && !live.acceptsFrames, "restore cursor and switch to fallback on failure")
    expect(wait { live.acceptsFrames }, "WebKit automatically reloads after failure")
    expect(render([.action(.reset)])?.state != nil && !live.needsFallback,
           "live frames replace the fallback after successful reload")
    print("PetCursor animation, fallback atlases, audio, AppKit overlay and live WebKit renderer passed self-test.")
}
