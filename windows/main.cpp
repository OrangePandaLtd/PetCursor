#include "live.h"
#include "sprite.h"
#include "sound.h"
#include "settings.h"
#include "updates.h"
#include "system_arrow.h"
#include "volume.h"

#include <shellapi.h>

#include <array>
#include <chrono>
#include <cwchar>
#include <cwctype>
#include <iterator>
#include <memory>
#include <optional>

namespace {

constexpr wchar_t appName[] = L"PetCursor";
constexpr wchar_t windowClass[] = L"PetCursor.SpriteOverlay";
constexpr wchar_t leaseName[] = L"Local\\PetCursor.Windows.RunLease";
constexpr wchar_t legacyLeaseName[] = L"Local\\CatCursor.Windows.RunLease";
constexpr int cursorRecoveryBusy = 2;
constexpr UINT maintenanceTimer = 1;
constexpr int pauseHotkey = 1;
constexpr UINT trayMessage = WM_APP + 1;
constexpr int leftButton = 1 << 0;
constexpr int rightButton = 1 << 1;
constexpr int middleButton = 1 << 2;

enum MenuCommand : UINT {
    togglePause = 100,
    toggleArrow,
    toggleSound,
    sizeSmall,
    sizeMedium,
    sizeLarge,
    tabby,
    black,
    noir,
    quit,
    dog,
    pug,
    dachshund,
    hamster,
    rabbit,
    snow,
    silver,
    cocoa,
    redpanda,
    fennec,
    raccoon,
    otter,
    openSettings,
    aboutApp,
    appDiagnostics,
    showLog,
    checkUpdates,
    retryWebView,
    corgi
};

enum SpriteCoat : std::size_t { noirAtlas, tabbyAtlas, blackAtlas };
constexpr std::array<WORD, 3> spriteResources{ID_NOIR, ID_TABBY, ID_BLACK};

struct Character {
    MenuCommand command;
    const wchar_t* label;
    const wchar_t* live;
    SpriteCoat fallback;
    PetVoice voice;
};

constexpr Character characters[]{
#include "pets.inc"
};

void showError(const wchar_t* message) {
    MessageBoxW(nullptr, message, appName, MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
}

double nowSeconds() {
    using namespace std::chrono;
    static const auto origin = steady_clock::now();
    return duration<double>(steady_clock::now() - origin).count();
}

int physicalMouseButtons() {
    return ((GetAsyncKeyState(VK_LBUTTON) < 0) ? leftButton : 0) |
           ((GetAsyncKeyState(VK_RBUTTON) < 0) ? rightButton : 0) |
           ((GetAsyncKeyState(VK_MBUTTON) < 0) ? middleButton : 0);
}

bool systemCursorIsBusy() {
    static const HCURSOR wait = LoadCursorW(nullptr, IDC_WAIT);
    static const HCURSOR starting = LoadCursorW(nullptr, IDC_APPSTARTING);
    CURSORINFO cursor{};
    cursor.cbSize = sizeof(cursor);
    return GetCursorInfo(&cursor) && cursor.hCursor && (cursor.hCursor == wait || cursor.hCursor == starting);
}

class PetCursor {
public:
    PetCursor(HINSTANCE instance, HANDLE lease, bool spriteOnly)
        : instance_(instance), arrow_(lease), sound_(instance), spriteOnly_(spriteOnly),
          settings_(Preferences::load()) {}

    ~PetCursor() {
        if (window_) {
            DestroyWindow(window_);
        }
        if (trayIcon_) {
            DestroyIcon(trayIcon_);
        }
        if (frameTimer_) {
            CloseHandle(frameTimer_);
        }
    }

    bool start() {
        constexpr DWORD highResolution = 0x00000002;
        frameTimer_ = CreateWaitableTimerExW(nullptr, nullptr, highResolution, TIMER_ALL_ACCESS);
        if (!frameTimer_) {
            frameTimer_ = CreateWaitableTimerExW(nullptr, nullptr, 0, TIMER_ALL_ACCESS);
        }
        if (!frameTimer_) {
            showError(L"Не удалось создать таймер отрисовки.");
            return false;
        }
        for (std::size_t index = 0; index < std::size(characters); ++index) {
            if (settings_.character == characters[index].live) {
                character_ = index;
                break;
            }
        }
        reducedMotion_ = systemReducesMotion();

        taskbarCreated_ = RegisterWindowMessageW(L"TaskbarCreated");
        WNDCLASSW windowInfo{};
        windowInfo.hInstance = instance_;
        windowInfo.lpfnWndProc = dispatch;
        windowInfo.lpszClassName = windowClass;
        if (!RegisterClassW(&windowInfo) ||
            !CreateWindowExW(WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                            windowClass, appName, WS_POPUP, 0, 0, settings_.size, settings_.size,
                            nullptr, nullptr, instance_, this)) {
            showError(L"Не удалось создать окно питомца.");
            return false;
        }

        trayIcon_ = static_cast<HICON>(LoadImageW(instance_, MAKEINTRESOURCEW(ID_APP_ICON), IMAGE_ICON,
                                                GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), 0));
        if (!addTrayIcon() || !SetTimer(window_, maintenanceTimer, 250, nullptr)) {
            showError(L"Не удалось зарегистрировать PetCursor в области уведомлений.");
            return false;
        }

        RAWINPUTDEVICE mouse{0x01, 0x02, RIDEV_INPUTSINK, window_};
        if (!RegisterRawInputDevices(&mouse, 1, sizeof(mouse))) {
            logEvent(L"Не удалось зарегистрировать необработанный ввод мыши.");
        }
        updateKeyboardSubscription();
        if (!registerPauseHotkey(window_, pauseHotkey, settings_.hotkey)) {
            logEvent(L"Не удалось зарегистрировать горячую клавишу паузы.");
        }
        live_ = std::make_unique<LiveOverlay>(instance_, !spriteOnly_);
        logEvent(std::wstring(L"Запуск PetCursor ") + appVersion + (spriteOnly_ ? L", PNG." : L"."));
        configureAnimation();
        resetAnimation();
        maintain();
        scheduleFrame();
        return true;
    }

    int run() {
        for (;;) {
            const DWORD ready = MsgWaitForMultipleObjectsEx(1, &frameTimer_, INFINITE, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
            if (ready == WAIT_FAILED) return 1;
            MSG message{};
            for (unsigned count = 0; count < 64 && PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE); ++count) {
                if (message.message == WM_QUIT) return static_cast<int>(message.wParam);
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            if ((ready == WAIT_OBJECT_0 || WaitForSingleObject(frameTimer_, 0) == WAIT_OBJECT_0) && canDraw()) {
                draw();
                scheduleFrame();
            }
        }
    }

private:
    static LRESULT CALLBACK dispatch(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
        if (message == WM_NCCREATE) {
            const auto* create = reinterpret_cast<const CREATESTRUCTW*>(lparam);
            auto* app = static_cast<PetCursor*>(create->lpCreateParams);
            SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));
            app->window_ = window;
        }
        auto* app = reinterpret_cast<PetCursor*>(GetWindowLongPtrW(window, GWLP_USERDATA));
        return app ? app->handleMessage(message, wparam, lparam)
                   : DefWindowProcW(window, message, wparam, lparam);
    }

    LRESULT handleMessage(UINT message, WPARAM wparam, LPARAM lparam) {
        switch (message) {
        case WM_TIMER:
            if (wparam == maintenanceTimer) {
                maintain();
            }
            return 0;
        case WM_INPUT:
            if (canDraw()) handleInput(reinterpret_cast<HRAWINPUT>(lparam));
            break; // DefWindowProc also cleans up foreground raw input.
        case WM_HOTKEY:
            if (wparam == pauseHotkey && !menuOpen_ && !modal_) {
                togglePaused();
            }
            return 0;
        case WM_SETTINGCHANGE:
            reducedMotion_ = systemReducesMotion();
            break;
        case WM_POWERBROADCAST:
            if (wparam == PBT_APMSUSPEND) {
                suspended_ = true;
                hideOverlay();
            } else if (wparam == PBT_APMRESUMEAUTOMATIC) {
                suspended_ = false;
                resetAnimation();
                queueLiveEvent({LiveEvent::returned});
                scheduleFrame();
            } else if (wparam == PBT_APMPOWERSTATUSCHANGE) {
                checkPower();
            }
            return TRUE;
        case WM_NCHITTEST:
            return HTTRANSPARENT;
        case WM_MOUSEACTIVATE:
            return MA_NOACTIVATE;
        case WM_DISPLAYCHANGE:
            monitorBounds_ = {};
            displayQueryAt_ = -1;
            return 0;
        case WM_DPICHANGED:
            lastSide_ = 0;
            return 0;
        case trayMessage:
            if (LOWORD(lparam) == WM_CONTEXTMENU || LOWORD(lparam) == NIN_SELECT ||
                LOWORD(lparam) == NIN_KEYSELECT) {
                showMenu();
            }
            return 0;
        case WM_ENDSESSION:
            if (wparam) {
                shuttingDown_ = true;
                hideOverlay();
                live_.reset();
            }
            return 0;
        case WM_DESTROY: {
            sound_.stop();
            arrow_.setHidden(false);
            live_.reset();
            KillTimer(window_, maintenanceTimer);
            UnregisterHotKey(window_, pauseHotkey);
            logEvent(L"PetCursor завершён.");
            auto info = trayInfo();
            Shell_NotifyIconW(NIM_DELETE, &info);
            PostQuitMessage(0);
            return 0;
        }
        case WM_NCDESTROY: {
            const auto window = window_;
            window_ = nullptr;
            SetWindowLongPtrW(window, GWLP_USERDATA, 0);
            return DefWindowProcW(window, message, wparam, lparam);
        }
        default:
            if (message == taskbarCreated_) {
                addTrayIcon();
                return 0;
            }
        }
        return DefWindowProcW(window_, message, wparam, lparam);
    }

    NOTIFYICONDATAW trayInfo() const {
        NOTIFYICONDATAW info{};
        info.cbSize = sizeof(info);
        info.hWnd = window_;
        info.uID = 1;
        info.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
        info.uCallbackMessage = trayMessage;
        info.hIcon = trayIcon_ ? trayIcon_ : LoadIconW(nullptr, IDI_APPLICATION);
        std::copy_n(appName, std::size(appName), info.szTip);
        return info;
    }

    bool addTrayIcon() const {
        auto info = trayInfo();
        if (!Shell_NotifyIconW(NIM_ADD, &info)) {
            return false;
        }
        info.uVersion = NOTIFYICON_VERSION_4;
        Shell_NotifyIconW(NIM_SETVERSION, &info);
        return true;
    }

    void showMenu() {
        POINT point{};
        if (!live_ || shuttingDown_ || menuOpen_ || modal_ || !GetCursorPos(&point)) {
            return;
        }
        auto menu = CreatePopupMenu();
        if (!menu) {
            return;
        }
        const auto checked = [](bool value) -> UINT { return value ? MF_CHECKED : MF_UNCHECKED; };
        AppendMenuW(menu, MF_STRING | checked(paused_), togglePause, L"Пауза");
        AppendMenuW(menu, MF_STRING | checked(settings_.cursor != CursorMode::normal), toggleArrow,
                    L"Заменять системную стрелку");
        AppendMenuW(menu, MF_STRING | checked(settings_.sound), toggleSound, L"Звук");
        if (auto sizes = CreatePopupMenu()) {
            AppendMenuW(sizes, MF_STRING | checked(settings_.size == 48), sizeSmall, L"48 px");
            AppendMenuW(sizes, MF_STRING | checked(settings_.size == 64), sizeMedium, L"64 px");
            AppendMenuW(sizes, MF_STRING | checked(settings_.size == 96), sizeLarge, L"96 px");
            AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(sizes), L"Размер");
        }
        if (auto characterMenu = CreatePopupMenu()) {
            const std::size_t count = spriteOnly_ ? spriteResources.size() : std::size(characters);
            const std::size_t selected = spriteOnly_ ? static_cast<std::size_t>(characters[character_].fallback) : character_;
            for (std::size_t index = 0; index < count; ++index) {
                AppendMenuW(characterMenu, MF_STRING | checked(selected == index),
                            characters[index].command, characters[index].label);
            }
            AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(characterMenu), L"Персонаж");
        }
        AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
        AppendMenuW(menu, MF_STRING, openSettings, L"Настройки…");
        if (const auto support = CreatePopupMenu()) {
            AppendMenuW(support, MF_STRING, aboutApp, L"О приложении");
            AppendMenuW(support, MF_STRING, appDiagnostics, L"Диагностика");
            AppendMenuW(support, MF_STRING, showLog, L"Открыть журнал");
            AppendMenuW(support, MF_STRING | (spriteOnly_ ? MF_GRAYED : 0), retryWebView, L"Перезапустить WebView2");
            AppendMenuW(support, MF_STRING, checkUpdates, L"Проверить обновления…");
            AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(support), L"Справка");
        }
        AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
        AppendMenuW(menu, MF_STRING, quit, L"Выйти");

        if (!arrow_.setHidden(false)) {
            DestroyMenu(menu);
            showError(L"Не удалось восстановить системную стрелку.");
            return;
        }
        menuOpen_ = true;
        SetForegroundWindow(window_);
        hideOverlay();
        const auto command = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON,
                                            point.x, point.y, 0, window_, nullptr);
        PostMessageW(window_, WM_NULL, 0, 0);
        DestroyMenu(menu);
        menuOpen_ = false;
        handleMenu(command);
        if (canDraw()) {
            resetAnimation();
            scheduleFrame();
        }
    }

    void handleMenu(UINT command) {
        switch (command) {
        case togglePause:
            togglePaused();
            return;
        case toggleArrow:
            settings_.cursor = settings_.cursor == CursorMode::normal ? CursorMode::dynamic : CursorMode::normal;
            break;
        case toggleSound:
            settings_.sound = !settings_.sound;
            refreshSound();
            break;
        case sizeSmall:
        case sizeMedium:
        case sizeLarge:
            settings_.size = command == sizeSmall ? 48 : (command == sizeMedium ? 64 : 96);
            break;
        case openSettings:
            openSettingsDialog();
            return;
        case aboutApp:
            showAbout();
            return;
        case appDiagnostics:
            showDiagnostics();
            return;
        case showLog: {
            const auto path = logPath();
            if (!path.empty()) {
                if (reinterpret_cast<INT_PTR>(ShellExecuteW(window_, L"open", path.c_str(), nullptr, nullptr,
                                                           SW_SHOWNORMAL)) <= 32) {
                    const auto quoted = L"\"" + path + L"\"";
                    ShellExecuteW(window_, L"open", L"notepad.exe", quoted.c_str(), nullptr, SW_SHOWNORMAL);
                }
            }
            return;
        }
        case checkUpdates:
            modal_ = true;
            updates_.start(instance_, window_);
            modal_ = false;
            return;
        case retryWebView:
            live_->retry();
            arrowUnavailable_ = false;
            return;
        case quit:
            if (arrow_.setHidden(false)) {
                DestroyWindow(window_);
            } else {
                showError(L"Не удалось восстановить системную стрелку.");
            }
            return;
        default:
            for (std::size_t index = 0; index < std::size(characters); ++index) {
                if (characters[index].command == command) {
                    selectCharacter(index);
                    saveSettings();
                    break;
                }
            }
            return;
        }
        arrowUnavailable_ = false;
        saveSettings();
    }

    void selectCharacter(std::size_t index) {
        if (index == character_) {
            return;
        }
        character_ = index;
        sound_.reset();
        resetAnimation();
        settings_.character = characters[index].live;
    }

    void saveSettings() {
        if (!settings_.save()) {
            logEvent(L"Не удалось сохранить настройки.");
            showError(L"Windows не сохранила настройки PetCursor.");
        }
    }

    bool canDraw() const {
        return window_ && !paused_ && !menuOpen_ && !modal_ && !excluded_ && !suspended_ && !shuttingDown_;
    }

    void hideOverlay() {
        if (frameTimer_) CancelWaitableTimer(frameTimer_);
        sound_.stop();
        if (!arrow_.setHidden(false)) logEvent(L"Не удалось восстановить системную стрелку.");
        ShowWindow(window_, SW_HIDE);
        if (live_) live_->hide();
        usingLive_ = false;
    }

    void togglePaused() {
        paused_ = !paused_;
        if (paused_) {
            hideOverlay();
        } else {
            resetAnimation();
            scheduleFrame();
        }
    }

    bool systemReducesMotion() const {
        BOOL animations = TRUE;
        SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &animations, 0);
        return !animations;
    }

    void configureAnimation() {
        animation_.configure(settings_.sleepAfter, settings_.sensitivity / 100.0, settings_.speed / 100.0);
    }

    void updateKeyboardSubscription() {
        RAWINPUTDEVICE keyboard{0x01, 0x06, static_cast<DWORD>(settings_.typingEvents ? RIDEV_INPUTSINK : RIDEV_REMOVE),
                                settings_.typingEvents ? window_ : nullptr};
        if (settings_.typingEvents || keyboardSubscribed_) {
            if (RegisterRawInputDevices(&keyboard, 1, sizeof(keyboard))) {
                keyboardSubscribed_ = settings_.typingEvents;
            } else {
                logEvent(L"Не удалось изменить подписку на ввод с клавиатуры.");
            }
        }
    }

    void openSettingsDialog() {
        auto edited = settings_;
        modal_ = true;
        if (editPreferences(instance_, window_, edited)) {
            if (edited.hotkey != settings_.hotkey) {
                UnregisterHotKey(window_, pauseHotkey);
                if (!registerPauseHotkey(window_, pauseHotkey, edited.hotkey)) {
                    registerPauseHotkey(window_, pauseHotkey, settings_.hotkey);
                    edited.hotkey = settings_.hotkey;
                    showError(L"Горячая клавиша занята или задана без Ctrl, Alt или Shift. Сохранена прежняя комбинация.");
                }
            }
            if (edited.startup != settings_.startup && !setAutostart(edited.startup)) {
                edited.startup = settings_.startup;
                showError(L"Не удалось изменить автозапуск.");
            }
            settings_ = std::move(edited);
            arrowUnavailable_ = false;
            configureAnimation();
            soundVolume_ = -1; // Force a refresh when only a category gain changed.
            updateKeyboardSubscription();
            saveSettings();
        }
        modal_ = false;
        maintain();
    }

    void showAbout() {
        modal_ = true;
        const auto message = std::wstring(L"PetCursor ") + appVersion +
            L"\n\nПитомец рядом с указателем Windows.\nНастройки и пауза доступны в меню значка в области уведомлений.";
        MessageBoxW(window_, message.c_str(), appName, MB_OK | MB_ICONINFORMATION);
        modal_ = false;
    }

    void showDiagnostics() {
        modal_ = true;
        const auto metrics = lastRendererLive_ ? live_->metrics() : spriteMetrics_;
        wchar_t measured[100]{};
        std::swprintf(measured, std::size(measured), L"\nИзмерено: %.1f кадров/с, последний кадр %.1f мс",
                      metrics.fps, metrics.milliseconds);
        const auto message = std::wstring(L"Версия ") + appVersion + L"\nОтрисовка: " + live_->status() + measured +
            L"\nПредел частоты кадров: " + std::to_wstring(frameRate_) + L" кадров/с" +
            L"\nРежим: " + (paused_ ? L"пауза" : excluded_ ? L"исключение" : L"активен") +
            L"\nЖурнал: " + logPath();
        MessageBoxW(window_, message.c_str(), L"Диагностика PetCursor", MB_OK | MB_ICONINFORMATION);
        modal_ = false;
    }

    void refreshSound() {
        SYSTEMTIME local{};
        GetLocalTime(&local);
        const int hour = local.wHour;
        const bool inRange = settings_.nightStart < settings_.nightEnd
            ? hour >= settings_.nightStart && hour < settings_.nightEnd
            : hour >= settings_.nightStart || hour < settings_.nightEnd;
        const bool quiet = settings_.night && inRange;
        if (quiet != night_ || settings_.sound != soundEnabled_ || settings_.volume != soundVolume_ ||
            settings_.soundCategories != soundCategories_) {
            night_ = quiet;
            soundEnabled_ = settings_.sound;
            soundVolume_ = settings_.volume;
            soundCategories_ = settings_.soundCategories;
            sound_.configure(soundEnabled_ && !night_, settings_);
        }
    }

    static std::wstring_view executableName(std::wstring_view path) {
        const auto slash = path.find_last_of(L"/\\");
        return slash == path.npos ? path : path.substr(slash + 1);
    }

    bool isExcluded(std::wstring_view exe) const {
        std::wstring_view remaining(settings_.excludedApps);
        while (!remaining.empty()) {
            const auto separator = remaining.find_first_of(L";,\r\n");
            auto item = remaining.substr(0, separator);
            while (!item.empty() && std::iswspace(item.front())) item.remove_prefix(1);
            while (!item.empty() && std::iswspace(item.back())) item.remove_suffix(1);
            item = executableName(item);
            if (!item.empty() && CompareStringOrdinal(item.data(), static_cast<int>(item.size()),
                    exe.data(), static_cast<int>(exe.size()), TRUE) == CSTR_EQUAL) return true;
            if (separator == remaining.npos) break;
            remaining.remove_prefix(separator + 1);
        }
        return false;
    }

    bool foregroundExcluded() {
        const HWND active = GetForegroundWindow();
        if (!active) return excluded_;
        DWORD pid{};
        GetWindowThreadProcessId(active, &pid);
        if (pid == GetCurrentProcessId()) return excluded_;
        if (pid != foregroundPid_) {
            foregroundPid_ = pid;
            foregroundExe_.clear();
            const auto process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
            if (process) {
                std::wstring path(32768, L'\0');
                DWORD length = static_cast<DWORD>(path.size());
                if (QueryFullProcessImageNameW(process, 0, path.data(), &length)) {
                    foregroundExe_ = executableName(std::wstring_view(path.data(), length));
                }
                CloseHandle(process);
            }
        }
        if (!foregroundExe_.empty() && isExcluded(foregroundExe_)) return true;
        if (!settings_.pauseGames && !settings_.pauseVideo && !settings_.pauseSharing) return false;
        QUERY_USER_NOTIFICATION_STATE notification{};
        SHQueryUserNotificationState(&notification);
        if (settings_.pauseSharing && (notification == QUNS_PRESENTATION_MODE || screenMirrored() ||
                                       sharingWindow(active))) return true;
        if (settings_.pauseGames && notification == QUNS_RUNNING_D3D_FULL_SCREEN) return true;
        if (!settings_.pauseGames && !settings_.pauseVideo) return false;
        RECT bounds{};
        MONITORINFO monitor{};
        monitor.cbSize = sizeof(monitor);
        if (!GetWindowRect(active, &bounds) || !GetMonitorInfoW(MonitorFromWindow(active, MONITOR_DEFAULTTONEAREST), &monitor) ||
            bounds.left > monitor.rcMonitor.left || bounds.top > monitor.rcMonitor.top ||
            bounds.right < monitor.rcMonitor.right || bounds.bottom < monitor.rcMonitor.bottom) return false;
        const auto style = GetWindowLongPtrW(active, GWL_STYLE);
        if ((style & WS_CAPTION) == WS_CAPTION && IsZoomed(active)) return false;
        constexpr const wchar_t* playback[]{
            L"chrome.exe", L"msedge.exe", L"firefox.exe", L"brave.exe", L"opera.exe", L"vivaldi.exe",
            L"vlc.exe", L"mpv.exe", L"wmplayer.exe", L"Video.UI.exe", L"MediaPlayer.exe",
        };
        const bool video = std::any_of(std::begin(playback), std::end(playback), [this](const wchar_t* name) {
            return _wcsicmp(foregroundExe_.c_str(), name) == 0;
        });
        return video ? settings_.pauseVideo : settings_.pauseGames && !foregroundExe_.empty() &&
            _wcsicmp(foregroundExe_.c_str(), L"explorer.exe") != 0;
    }

    bool screenMirrored() {
        const auto now = nowSeconds();
        if (now < displayQueryAt_) return mirroredDisplay_;
        displayQueryAt_ = now + 2;
        UINT32 paths{}, modes{};
        if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &paths, &modes) != ERROR_SUCCESS || paths < 2) {
            mirroredDisplay_ = false;
            return false;
        }
        std::vector<DISPLAYCONFIG_PATH_INFO> displays(paths);
        std::vector<DISPLAYCONFIG_MODE_INFO> displayModes(modes);
        if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &paths, displays.data(), &modes, displayModes.data(),
                               nullptr) != ERROR_SUCCESS) return mirroredDisplay_;
        mirroredDisplay_ = false;
        for (UINT32 index = 0; index < paths; ++index) {
            const auto& source = displays[index].sourceInfo;
            const auto sameSource = [&source](const DISPLAYCONFIG_PATH_INFO& path) {
                return path.sourceInfo.id == source.id && path.sourceInfo.adapterId.LowPart == source.adapterId.LowPart &&
                    path.sourceInfo.adapterId.HighPart == source.adapterId.HighPart;
            };
            if (std::any_of(displays.begin() + index + 1, displays.begin() + paths, sameSource)) {
                mirroredDisplay_ = true;
                break;
            }
        }
        return mirroredDisplay_;
    }

    bool sharingWindow(HWND active) const {
        constexpr const wchar_t* meetingApps[]{L"zoom.exe", L"teams.exe", L"ms-teams.exe", L"powerpnt.exe"};
        if (std::none_of(std::begin(meetingApps), std::end(meetingApps), [this](const wchar_t* name) {
            return _wcsicmp(foregroundExe_.c_str(), name) == 0;
        })) return false;
        std::array<wchar_t, 512> title{};
        const auto length = GetWindowTextW(active, title.data(), static_cast<int>(title.size()));
        if (length <= 0) return false;
        CharLowerBuffW(title.data(), length);
        const std::wstring_view description(title.data(), length);
        constexpr std::wstring_view sharingLabels[]{L"slide show", L"screen sharing", L"показ слайдов",
                                                    L"демонстрация экрана", L"screen share"};
        return std::any_of(std::begin(sharingLabels), std::end(sharingLabels), [description](std::wstring_view phrase) {
            return description.find(phrase) != description.npos;
        });
    }

    void checkPower() {
        SYSTEM_POWER_STATUS status{};
        if (!GetSystemPowerStatus(&status)) return;
        if (settings_.powerEvents && canDraw()) {
            if (powerKnown_ && status.ACLineStatus == 1 && acStatus_ == 0) {
                queueLiveEvent({LiveEvent::charging});
                if (!live_->acceptsInput()) animation_.react(nowSeconds(), stretch);
                wakeForInput();
            } else if (powerKnown_ && status.ACLineStatus == 0 && status.BatteryLifePercent <= 15 &&
                       (batteryPercent_ > 15 || acStatus_ == 1)) {
                queueLiveEvent({LiveEvent::lowBattery});
                if (!live_->acceptsInput()) animation_.react(nowSeconds(), lieDown);
                wakeForInput();
            }
        }
        powerKnown_ = true;
        acStatus_ = status.ACLineStatus;
        batteryPercent_ = status.BatteryLifePercent;
    }

    void maintain() {
        if (shuttingDown_ || !window_) return;
        if (!menuOpen_ && !modal_) {
            refreshSound();
            const bool next = foregroundExcluded();
            if (next != excluded_) {
                excluded_ = next;
                if (excluded_) {
                    hideOverlay();
                } else if (canDraw()) {
                    resetAnimation();
                    scheduleFrame();
                }
            }
            if (updates_.resultReady()) {
                modal_ = true;
                hideOverlay();
                updates_.displayResult(window_);
                modal_ = false;
                resetAnimation();
                scheduleFrame();
            }
        }
        if (!canDraw()) {
            if (arrow_.hidden()) arrow_.setHidden(false);
            if (live_) live_->trimWhenHidden();
        }
        checkPower();
    }

    void scheduleFrame() {
        if (!canDraw()) return;
        int rate = std::max(frameRate_, nowSeconds() <= activeUntil_ ? 120 : 0);
        if (settings_.energySaver || reducedMotion_) rate = std::min(rate, 60);
        const double due = std::max(0.0001, lastFrameAt_ + 1.0 / rate - nowSeconds());
        LARGE_INTEGER deadline{};
        deadline.QuadPart = -static_cast<LONGLONG>(due * 10000000);
        SetWaitableTimer(frameTimer_, &deadline, 0, nullptr, nullptr, FALSE);
    }

    void wakeForInput() {
        const auto now = nowSeconds();
        const bool waking = now > activeUntil_;
        activeUntil_ = now + 0.20;
        if (waking) scheduleFrame();
    }

    void resetAnimation() {
        POINT point{};
        GetCursorPos(&point);
        animation_.reset(nowSeconds(), {point.x, point.y});
        volume_.reset();
        polledButtons_ = physicalMouseButtons();
        liveEvents_.assign(1, {LiveEvent::reset});
        fileCandidate_ = false;
        lastSide_ = 0;
        frameRate_ = 24;
        lastFrameAt_ = -1;
        activeUntil_ = -1;
    }

    void queueLiveEvent(LiveInput input) {
        if (live_ && live_->acceptsInput() && liveEvents_.size() < 64) {
            liveEvents_.push_back(input);
        }
    }

    void handleInput(HRAWINPUT input) {
        RAWINPUT event{};
        UINT length = sizeof(event);
        if (GetRawInputData(input, RID_INPUT, &event, &length, sizeof(RAWINPUTHEADER)) == UINT(-1)) return;
        const double now = nowSeconds();
        if (event.header.dwType == RIM_TYPEKEYBOARD && settings_.typingEvents) {
            if ((event.data.keyboard.Flags & RI_KEY_BREAK) && now - lastTyping_ >= 0.15) {
                lastTyping_ = now;
                queueLiveEvent({LiveEvent::typing});
                if (!live_->acceptsInput()) animation_.react(now, leftPaw);
                wakeForInput();
            }
            return;
        }
        if (event.header.dwType != RIM_TYPEMOUSE) return;
        const auto flags = event.data.mouse.usButtonFlags;
        if (flags || event.data.mouse.lLastX || event.data.mouse.lLastY) wakeForInput();
        if (flags & (RI_MOUSE_WHEEL | RI_MOUSE_HWHEEL)) {
            if (!usingLive_) animation_.scroll(now);
            queueLiveEvent({LiveEvent::wheel, {}, static_cast<SHORT>(event.data.mouse.usButtonData)});
        }
        const int pressed = ((flags & RI_MOUSE_LEFT_BUTTON_DOWN) ? leftButton : 0) |
                            ((flags & RI_MOUSE_RIGHT_BUTTON_DOWN) ? rightButton : 0) |
                            ((flags & RI_MOUSE_MIDDLE_BUTTON_DOWN) ? middleButton : 0);
        if (pressed != 0) {
            POINT point{};
            if (GetCursorPos(&point)) {
                recordTap(now, {point.x, point.y}, pressed, physicalMouseButtons() | pressed, true);
            }
        }
        if ((flags & (RI_MOUSE_LEFT_BUTTON_UP | RI_MOUSE_RIGHT_BUTTON_UP | RI_MOUSE_MIDDLE_BUTTON_UP)) &&
            physicalMouseButtons() == 0) {
            queueLiveEvent({LiveEvent::up});
        }
    }

    void recordTap(double now, CursorPoint point, int pressed, int allButtons, bool fromRawInput) {
        // A physical press can arrive through both raw input and polling.
        if (pressed == lastTapButtons_ && fromRawInput != lastTapFromRawInput_ && now - lastTap_ < 0.045) {
            return;
        }
        lastTap_ = now;
        lastTapButtons_ = pressed;
        lastTapFromRawInput_ = fromRawInput;
        if (pressed & leftButton) {
            fileCandidate_ = live_->acceptsInput() && inExplorerView({point.x, point.y});
            fileStart_ = point;
        }
        const bool both = (pressed & middleButton) ||
                          (allButtons & (leftButton | rightButton)) == (leftButton | rightButton);
        const bool right = (pressed & rightButton) != 0;
        if (!usingLive_) animation_.tap(now, point, right, both);
        queueLiveEvent({both ? LiveEvent::both : (right ? LiveEvent::right : LiveEvent::left), {point.x, point.y}});
    }

    static bool inExplorerView(POINT point) {
        const auto control = WindowFromPoint(point);
        if (!control) return false;
        const auto root = GetAncestor(control, GA_ROOT);
        wchar_t name[64]{};
        if (!GetClassNameW(root, name, static_cast<int>(std::size(name))) ||
            (std::wcscmp(name, L"CabinetWClass") != 0 && std::wcscmp(name, L"ExploreWClass") != 0 &&
             std::wcscmp(name, L"Progman") != 0 && std::wcscmp(name, L"WorkerW") != 0)) {
            return false;
        }
        for (auto window = control; window && window != root; window = GetAncestor(window, GA_PARENT)) {
            if (GetClassNameW(window, name, static_cast<int>(std::size(name))) &&
                std::wcscmp(name, L"SHELLDLL_DefView") == 0) return true;
        }
        return false;
    }

    void draw() {
        const auto began = FrameMetrics::Clock::now();
        lastFrameAt_ = nowSeconds();
        POINT point{};
        if (!GetCursorPos(&point)) {
            hideOverlay();
            return;
        }
        if (arrow_.hidden() && !arrow_.watchdogAlive()) {
            arrowUnavailable_ = true;
            arrow_.setHidden(false);
            logEvent(L"Процесс восстановления стрелки завершился.");
        }

        const auto now = lastFrameAt_;
        sound_.tick(now);
        const bool volumeChanged = volume_.changed(now);
        if (volumeChanged) queueLiveEvent({LiveEvent::volume});
        const CursorPoint position{point.x, point.y};
        const int buttons = physicalMouseButtons();
        const int pressed = buttons & ~polledButtons_;
        if (pressed != 0) recordTap(now, position, pressed, buttons, false);
        if (!buttons && polledButtons_) queueLiveEvent({LiveEvent::up});
        polledButtons_ = buttons;
        if (!(buttons & leftButton)) {
            fileCandidate_ = false;
        } else if (fileCandidate_ &&
                   (std::abs(point.x - fileStart_.x) >= GetSystemMetrics(SM_CXDRAG) ||
                    std::abs(point.y - fileStart_.y) >= GetSystemMetrics(SM_CYDRAG))) {
            fileCandidate_ = false;
            queueLiveEvent({LiveEvent::file});
        }

        const bool busy = systemCursorIsBusy();
        const auto& character = characters[character_];
        const auto cursorMode = arrowUnavailable_ || settings_.opacity < 20 ? CursorMode::normal : settings_.cursor;
        if (!PtInRect(&monitorBounds_, point)) {
            MONITORINFO monitor{};
            monitor.cbSize = sizeof(monitor);
            if (GetMonitorInfoW(MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST), &monitor)) {
                monitorBounds_ = monitor.rcMonitor;
            }
        }
        const int margin = settings_.size;
        const int edgeX = point.x - monitorBounds_.left < margin ? -1 : monitorBounds_.right - point.x <= margin ? 1 : 0;
        const int edgeY = point.y - monitorBounds_.top < margin ? -1 : monitorBounds_.bottom - point.y <= margin ? 1 : 0;
        if (live_) {
            // Pass the effective cursor mode without copying the stored text fields each frame.
            if (live_->draw(point, character.live, buttons, busy, settings_, cursorMode, reducedMotion_,
                            edgeX, edgeY, liveEvents_)) {
                if (!usingLive_) {
                    usingLive_ = true;
                    sound_.reset();
                    ShowWindow(window_, SW_HIDE);
                    discardFallback();
                }
                lastRendererLive_ = true;
                frameRate_ = live_->frameRate();
                sound_.play(live_->takeSound(), character.voice, now);
                updateArrow(cursorMode);
                return;
            }
            // A resumed renderer can still be waiting for its first frame.
            // Keep the system cursor visible during that wait and only decode
            // the fallback after the renderer has actually failed.
            if (lastRendererLive_ && live_->acceptsInput()) return;
        }

        if (usingLive_) {
            usingLive_ = false;
            arrow_.setHidden(false);
            resetAnimation();
            lastFrameAt_ = now;
            sound_.reset();
        }
        if (volumeChanged) animation_.volumeChanged(now);
        const auto frame = animation_.advance(now, position, buttons != 0, busy);
        frameRate_ = frame.row == sleep ? 10 : (frame.row == sit || frame.row == lieDown ? 15 : frame.row == idle ? 24 : 120);
        const auto dpi = GetDpiForWindow(window_);
        const int side = MulDiv(settings_.size, dpi ? dpi : USER_DEFAULT_SCREEN_DPI, USER_DEFAULT_SCREEN_DPI);
        const bool marker = cursorMode == CursorMode::precise ||
            (cursorMode == CursorMode::dynamic && (frame.row < idle || frame.row == spinFall || frame.row == purr));
        if (!present(frame, point, side, marker, cursorMode != CursorMode::normal)) {
            arrow_.setHidden(false);
            ShowWindow(window_, SW_HIDE);
            return;
        }
        if (!IsWindowVisible(window_)) ShowWindow(window_, SW_SHOWNOACTIVATE);
        lastRendererLive_ = false;
        spriteMetrics_.record(began);
        sound_.onFrame(frame, PetVoice::cat, now);
        if (!updateArrow(cursorMode)) present(frame, point, side, false);
    }

    bool updateArrow(CursorMode mode) {
        const bool desired = mode != CursorMode::normal;
        if (!arrow_.setHidden(desired)) {
            if (desired) {
                arrowUnavailable_ = true;
                logEvent(L"Не удалось скрыть системную стрелку.");
            }
            return false;
        }
        return true;
    }

    bool present(SpriteFrame frame, POINT point, int side, bool marker, bool centered = false) {
        const auto atlasIndex = characters[character_].fallback;
        if (loadedAtlas_ != atlasIndex && !loadAtlas(atlasIndex)) return false;
        const int opacity = settings_.opacity;
        const int offset = centered ? 0 : side * settings_.distance / 400;
        if (side == lastSide_ && frame == lastFrame_ && marker == lastMarker_ && atlasIndex == lastAtlas_ &&
            opacity == lastOpacity_ && offset == lastOffset_ && point.x == lastPoint_.x && point.y == lastPoint_.y) {
            return true;
        }
        const auto raster = atlas_.raster(frame, side);
        if (!surface_.resize(raster.extent())) {
            return false;
        }
        if (side != lastSide_ || !(frame == lastFrame_) || marker != lastMarker_ || atlasIndex != lastAtlas_) {
            atlas_.draw(surface_.pixels(), raster, marker);
        }
        POINT topLeft{point.x - raster.center() + offset, point.y - raster.center() + offset};
        POINT source{};
        SIZE extent{raster.extent(), raster.extent()};
        BLENDFUNCTION blend{AC_SRC_OVER, 0, static_cast<BYTE>(opacity * 255 / 100), AC_SRC_ALPHA};
        if (!UpdateLayeredWindow(window_, nullptr, &topLeft, &extent, surface_.dc(), &source, 0, &blend, ULW_ALPHA)) {
            return false;
        }
        lastOpacity_ = opacity;
        lastOffset_ = offset;
        lastSide_ = side;
        lastFrame_ = frame;
        lastMarker_ = marker;
        lastAtlas_ = atlasIndex;
        lastPoint_ = point;
        return true;
    }

    bool loadAtlas(SpriteCoat index) {
        if (atlasFailed_[index]) return false;
        loadedAtlas_.reset();
        lastSide_ = 0;
        Microsoft::WRL::ComPtr<IWICImagingFactory> factory;
        if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                                    IID_PPV_ARGS(factory.GetAddressOf()))) ||
            !atlas_.load(instance_, spriteResources[index], factory.Get())) {
            atlas_ = {};
            atlasFailed_[index] = true;
            logEvent(L"Не удалось загрузить резервный PNG-атлас.");
            return false;
        }
        loadedAtlas_ = index;
        return true;
    }

    void discardFallback() {
        atlas_ = {};
        loadedAtlas_.reset();
        surface_.reset();
        lastSide_ = 0;
    }

    HINSTANCE instance_{};
    HWND window_{};
    HICON trayIcon_{};
    HANDLE frameTimer_{};
    UINT taskbarCreated_{};
    SystemArrow arrow_;
    SoundPlayer sound_;
    VolumeMonitor volume_;
    SpriteAtlas atlas_;
    std::optional<SpriteCoat> loadedAtlas_;
    std::array<bool, spriteResources.size()> atlasFailed_{};
    SpriteSurface surface_;
    Animation animation_;
    FrameMetrics spriteMetrics_;
    std::unique_ptr<LiveOverlay> live_;
    std::vector<LiveInput> liveEvents_;
    const bool spriteOnly_;
    Preferences settings_;
    UpdateChecker updates_;
    bool paused_ = false;
    bool menuOpen_ = false;
    bool modal_ = false;
    bool excluded_ = false;
    bool suspended_ = false;
    bool shuttingDown_ = false;
    bool usingLive_ = false;
    bool lastRendererLive_ = false;
    bool fileCandidate_ = false;
    bool arrowUnavailable_ = false;
    bool lastMarker_ = false;
    bool lastTapFromRawInput_ = false;
    bool night_ = false;
    bool soundEnabled_ = true;
    bool reducedMotion_ = false;
    bool keyboardSubscribed_ = false;
    bool powerKnown_ = false;
    bool mirroredDisplay_ = false;
    double displayQueryAt_ = -1;
    double lastTap_ = -1;
    double lastTyping_ = -1000;
    double lastFrameAt_ = -1;
    double activeUntil_ = -1;
    int lastTapButtons_ = 0;
    int polledButtons_ = 0;
    int lastSide_ = 0;
    int lastOpacity_ = 100;
    int lastOffset_ = 0;
    int soundVolume_ = -1;
    int frameRate_ = 24;
    unsigned soundCategories_ = 0;
    BYTE acStatus_ = 255;
    BYTE batteryPercent_ = 255;
    DWORD foregroundPid_ = 0;
    std::wstring foregroundExe_;
    std::size_t character_ = 0;
    SpriteCoat lastAtlas_ = noirAtlas;
    CursorPoint fileStart_{};
    POINT lastPoint_{};
    RECT monitorBounds_{};
    SpriteFrame lastFrame_{};

};

} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, LPWSTR, int) {
    int count = 0;
    auto argv = CommandLineToArgvW(GetCommandLineW(), &count);
    if (argv && count >= 2 && std::wcscmp(argv[1], L"--cursor-watchdog") == 0) {
        const auto result = SystemArrow::watch(count, argv);
        LocalFree(argv);
        return result;
    }
    const bool recover = argv && count == 2 && std::wcscmp(argv[1], L"--restore-cursor") == 0;
    const bool spriteOnly = argv && count == 2 && std::wcscmp(argv[1], L"--sprite") == 0;
    LocalFree(argv);
    using Lease = std::unique_ptr<void, decltype(&CloseHandle)>;
    Lease lease(CreateEventW(nullptr, TRUE, FALSE, leaseName), &CloseHandle);
    const auto leaseError = GetLastError();
    if (lease && leaseError == ERROR_ALREADY_EXISTS) return recover ? cursorRecoveryBusy : 0;
    // The watchdog retains the shared lease through cursor restoration, excluding both versions.
    Lease sharedLease(CreateEventW(nullptr, TRUE, FALSE, legacyLeaseName), &CloseHandle);
    const auto sharedLeaseError = GetLastError();
    if (!lease || !sharedLease) {
        showError(L"Не удалось запустить PetCursor.");
        return 1;
    }
    if (sharedLeaseError == ERROR_ALREADY_EXISTS) return recover ? cursorRecoveryBusy : 0;
    if (recover) return SystemArrow::restoreScheme() ? 0 : 1;
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) {
        showError(L"Не удалось инициализировать компоненты Windows.");
        return 1;
    }

    int result = 1;
    {
        PetCursor app(instance, sharedLease.get(), spriteOnly);
        if (app.start()) {
            result = app.run();
        }
    }
    CoUninitialize();
    return result;
}
