#include "settings.h"
#include "resource.h"

#include <shlobj.h>

#include <algorithm>
#include <array>
#include <cwchar>
#include <limits>
#include <utility>

namespace {
constexpr wchar_t settingsKey[] = L"Software\\PetCursor";
constexpr wchar_t legacySettingsKey[] = L"Software\\CatCursor";
constexpr wchar_t runKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
constexpr wchar_t runValue[] = L"PetCursor";
constexpr wchar_t legacyRunValue[] = L"CatCursor";
constexpr wchar_t storedPreferences[] = L"PreferencesV1";
constexpr wchar_t updateSource[] = L"UpdateSource";

DWORD readLegacyNumber(const wchar_t* name, DWORD fallback) {
    DWORD value{};
    DWORD bytes = sizeof(value);
    return RegGetValueW(HKEY_CURRENT_USER, legacySettingsKey, name, RRF_RT_REG_DWORD,
                        nullptr, &value, &bytes) == ERROR_SUCCESS ? value : fallback;
}

std::wstring readRegistryString(const wchar_t* key, const wchar_t* name, DWORD type) {
    DWORD bytes = 0;
    if (RegGetValueW(HKEY_CURRENT_USER, key, name, type, nullptr, nullptr, &bytes) != ERROR_SUCCESS ||
        bytes < sizeof(wchar_t) || bytes > 65536 || bytes % sizeof(wchar_t)) {
        return {};
    }
    std::wstring value(bytes / sizeof(wchar_t), L'\0');
    if (RegGetValueW(HKEY_CURRENT_USER, key, name, type, nullptr, value.data(), &bytes) != ERROR_SUCCESS) {
        return {};
    }
    if (type == RRF_RT_REG_SZ) {
        const auto end = value.find(L'\0');
        if (end != std::wstring::npos) value.resize(end);
    }
    return value;
}

std::wstring_view setting(std::wstring_view items, std::wstring_view name) {
    while (!items.empty() && items.front() != L'\0') {
        const auto end = items.find(L'\0');
        if (end == items.npos) return {};
        const auto entry = items.substr(0, end);
        if (entry.size() > name.size() && entry[name.size()] == L'=' && entry.substr(0, name.size()) == name) {
            return entry.substr(name.size() + 1);
        }
        items.remove_prefix(end + 1);
    }
    return {};
}

DWORD parseNumber(std::wstring_view text, DWORD fallback) {
    unsigned long long value = 0;
    if (text.empty() || text.size() > 10) return fallback;
    for (const auto ch : text) {
        if (ch < L'0' || ch > L'9') return fallback;
        value = value * 10 + static_cast<unsigned>(ch - L'0');
    }
    return value <= std::numeric_limits<DWORD>::max() ? static_cast<DWORD>(value) : fallback;
}

bool setString(const wchar_t* key, const wchar_t* name, const std::wstring& value) {
    return RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ, value.c_str(),
                          static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
}

bool deleteRunValue(const wchar_t* name) {
    const auto result = RegDeleteKeyValueW(HKEY_CURRENT_USER, runKey, name);
    return result == ERROR_SUCCESS || result == ERROR_FILE_NOT_FOUND || result == ERROR_PATH_NOT_FOUND;
}

std::wstring localAppDataDirectory() {
    PWSTR folder{};
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &folder))) {
        CoTaskMemFree(folder);
        return {};
    }
    std::wstring path(folder);
    CoTaskMemFree(folder);
    return path;
}

struct NumberField {
    const wchar_t* name;
    int Preferences::*member;
    int control;
    int min;
    int max;
};

constexpr NumberField numbers[] {
    {L"PawsVolume", &Preferences::pawsVolume, IDC_PC_PAWS_GAIN, 0, 100},
    {L"MotionVolume", &Preferences::motionVolume, IDC_PC_MOTION_GAIN, 0, 100},
    {L"VoiceVolume", &Preferences::voiceVolume, IDC_PC_VOICE_GAIN, 0, 100},
    {L"RestVolume", &Preferences::restVolume, IDC_PC_REST_GAIN, 0, 100},
    {L"ShakeVolume", &Preferences::shakeVolume, IDC_PC_SHAKE_GAIN, 0, 100},
    {L"Size", &Preferences::size, IDC_PC_SIZE, 24, 160},
    {L"Opacity", &Preferences::opacity, IDC_PC_OPACITY, 20, 100},
    {L"Volume", &Preferences::volume, IDC_PC_VOLUME, 0, 100},
    {L"SleepAfter", &Preferences::sleepAfter, IDC_PC_SLEEP, 0, 3600},
    {L"Sensitivity", &Preferences::sensitivity, IDC_PC_SENSITIVITY, 50, 200},
    {L"Speed", &Preferences::speed, IDC_PC_SPEED, 50, 200},
    {L"Distance", &Preferences::distance, IDC_PC_DISTANCE, 50, 200},
    {L"NightStart", &Preferences::nightStart, IDC_PC_FROM, 0, 23},
    {L"NightEnd", &Preferences::nightEnd, IDC_PC_TO, 0, 23},
};

struct SwitchField {
    const wchar_t* name;
    bool Preferences::*member;
    int control;
};

constexpr SwitchField switches[] {
    {L"SoundEnabled", &Preferences::sound, IDC_PC_SOUND},
    {L"EnergySaver", &Preferences::energySaver, IDC_PC_ENERGY},
    {L"PauseGames", &Preferences::pauseGames, IDC_PC_GAMES},
    {L"PauseVideo", &Preferences::pauseVideo, IDC_PC_VIDEO},
    {L"PauseSharing", &Preferences::pauseSharing, IDC_PC_SHARING},
    {L"NightEnabled", &Preferences::night, IDC_PC_NIGHT},
    {L"PowerEvents", &Preferences::powerEvents, IDC_PC_POWER},
    {L"TypingEvents", &Preferences::typingEvents, IDC_PC_PRINT},
    {L"Personality", &Preferences::personality, IDC_PC_PERSONALITY},
};

constexpr std::array categoryChecks{
    std::pair{soundPaws, IDC_PC_PAWS}, std::pair{soundMotion, IDC_PC_MOTION},
    std::pair{soundVoice, IDC_PC_VOICE}, std::pair{soundRest, IDC_PC_REST}, std::pair{soundShake, IDC_PC_SHAKE},
};

INT_PTR CALLBACK settingsDialog(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_INITDIALOG) {
        auto& preferences = *reinterpret_cast<Preferences*>(lparam);
        SetWindowLongPtrW(window, DWLP_USER, lparam);
        for (const auto& field : numbers) {
            SetDlgItemInt(window, field.control, preferences.*field.member, FALSE);
            SendDlgItemMessageW(window, field.control, EM_SETLIMITTEXT, 4, 0);
        }
        for (const auto& field : switches) {
            CheckDlgButton(window, field.control, preferences.*field.member ? BST_CHECKED : BST_UNCHECKED);
        }
        for (const auto& item : categoryChecks) {
            CheckDlgButton(window, item.second, preferences.soundCategories & item.first ? BST_CHECKED : BST_UNCHECKED);
        }
        for (const auto* label : {L"Обычный", L"Динамический", L"Точный"}) {
            SendDlgItemMessageW(window, IDC_PC_CURSOR, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(label));
        }
        SendDlgItemMessageW(window, IDC_PC_CURSOR, CB_SETCURSEL, static_cast<WPARAM>(preferences.cursor), 0);
        SendDlgItemMessageW(window, IDC_PC_HOTKEY, HKM_SETHOTKEY, preferences.hotkey, 0);
        CheckDlgButton(window, IDC_PC_STARTUP, preferences.startup ? BST_CHECKED : BST_UNCHECKED);
        SendDlgItemMessageW(window, IDC_PC_EXCLUSIONS, EM_SETLIMITTEXT, 4096, 0);
        SetDlgItemTextW(window, IDC_PC_EXCLUSIONS, preferences.excludedApps.c_str());
        return TRUE;
    }
    if (message != WM_COMMAND) {
        return FALSE;
    }
    switch (LOWORD(wparam)) {
    case IDC_PC_CLEAR_HOTKEY:
        SendDlgItemMessageW(window, IDC_PC_HOTKEY, HKM_SETHOTKEY, 0, 0);
        return TRUE;
    case IDCANCEL:
        EndDialog(window, IDCANCEL);
        return TRUE;
    case IDOK: {
        auto& preferences = *reinterpret_cast<Preferences*>(GetWindowLongPtrW(window, DWLP_USER));
        auto edited = preferences;
        for (const auto& field : numbers) {
            BOOL valid;
            const UINT value = GetDlgItemInt(window, field.control, &valid, FALSE);
            if (valid && field.member == &Preferences::sleepAfter && value > 0 && value < 5) {
                MessageBoxW(window, L"Укажи 0, чтобы отключить сон, или время от 5 до 3600 секунд.",
                            L"Настройки PetCursor", MB_OK | MB_ICONWARNING);
                SetFocus(GetDlgItem(window, field.control));
                return TRUE;
            }
            if (!valid || value < static_cast<UINT>(field.min) || value > static_cast<UINT>(field.max)) {
                const auto error = L"Введи число от " + std::to_wstring(field.min) + L" до " +
                                   std::to_wstring(field.max) + L".";
                MessageBoxW(window, error.c_str(), L"Настройки PetCursor", MB_OK | MB_ICONWARNING);
                SetFocus(GetDlgItem(window, field.control));
                return TRUE;
            }
            edited.*field.member = static_cast<int>(value);
        }
        for (const auto& field : switches) {
            edited.*field.member = IsDlgButtonChecked(window, field.control) == BST_CHECKED;
        }
        edited.soundCategories = 0;
        for (const auto& item : categoryChecks) {
            if (IsDlgButtonChecked(window, item.second) == BST_CHECKED) {
                edited.soundCategories |= item.first;
            }
        }
        edited.cursor = static_cast<CursorMode>(SendDlgItemMessageW(window, IDC_PC_CURSOR, CB_GETCURSEL, 0, 0));
        edited.hotkey = static_cast<UINT>(SendDlgItemMessageW(window, IDC_PC_HOTKEY, HKM_GETHOTKEY, 0, 0));
        edited.startup = IsDlgButtonChecked(window, IDC_PC_STARTUP) == BST_CHECKED;
        std::array<wchar_t, 4097> text{};
        const int length = GetDlgItemTextW(window, IDC_PC_EXCLUSIONS, text.data(), static_cast<int>(text.size()));
        edited.excludedApps.assign(text.data(), length);
        preferences = std::move(edited);
        EndDialog(window, IDOK);
        return TRUE;
    }
    default:
        return FALSE;
    }
}
}

Preferences Preferences::load() {
    Preferences p;
    auto items = readRegistryString(settingsKey, storedPreferences, RRF_RT_REG_MULTI_SZ);
    const bool migrated = !items.empty();
    if (!migrated) items = readRegistryString(legacySettingsKey, storedPreferences, RRF_RT_REG_MULTI_SZ);
    const auto readNumber = [&items](const wchar_t* name, DWORD fallback) {
        return items.empty() ? readLegacyNumber(name, fallback) : parseNumber(setting(items, name), fallback);
    };
    for (const auto& field : numbers) {
        const DWORD value = readNumber(field.name, p.*field.member);
        p.*field.member = static_cast<int>(std::clamp(value, static_cast<DWORD>(field.min), static_cast<DWORD>(field.max)));
    }
    if (p.sleepAfter > 0 && p.sleepAfter < 5) p.sleepAfter = 5;
    for (const auto& field : switches) {
        p.*field.member = readNumber(field.name, p.*field.member) != 0;
    }
    p.soundCategories = readNumber(L"SoundCategories", p.soundCategories) & allSounds;
    p.cursor = static_cast<CursorMode>(std::min(readNumber(L"CursorMode", 0), DWORD{2}));
    p.hotkey = readNumber(L"PauseHotkey", p.hotkey) & 0xffff;
    p.startup = !readRegistryString(runKey, runValue, RRF_RT_REG_SZ).empty()
        || !readRegistryString(runKey, legacyRunValue, RRF_RT_REG_SZ).empty();
    const auto readString = [&items](const wchar_t* name) {
        return items.empty() ? readRegistryString(legacySettingsKey, name, RRF_RT_REG_SZ) : std::wstring(setting(items, name));
    };
    p.excludedApps = readString(L"ExcludedApps");
    auto character = readString(L"Character");
    if (!character.empty()) p.character = std::move(character);
    if (!migrated) {
        HKEY legacy{};
        if (RegOpenKeyExW(HKEY_CURRENT_USER, legacySettingsKey, 0, KEY_QUERY_VALUE, &legacy) == ERROR_SUCCESS) {
            RegCloseKey(legacy);
            p.save();
        }
    }
    return p;
}

bool Preferences::save() const {
    std::wstring entries;
    const auto append = [&entries](const wchar_t* name, const std::wstring& value) {
        entries.append(name);
        entries.push_back(L'=');
        entries.append(value);
        entries.push_back(L'\0');
    };
    for (const auto& field : numbers) {
        append(field.name, std::to_wstring(this->*field.member));
    }
    for (const auto& field : switches) {
        append(field.name, this->*field.member ? L"1" : L"0");
    }
    append(L"SoundCategories", std::to_wstring(soundCategories));
    append(L"CursorMode", std::to_wstring(static_cast<DWORD>(cursor)));
    append(L"PauseHotkey", std::to_wstring(hotkey));
    append(L"Character", character);
    append(L"ExcludedApps", excludedApps);
    return RegSetKeyValueW(HKEY_CURRENT_USER, settingsKey, storedPreferences, REG_MULTI_SZ, entries.c_str(),
                           static_cast<DWORD>((entries.size() + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
}

std::wstring executablePath() {
    std::wstring path(32768, L'\0');
    const auto length = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    if (length == 0 || length >= path.size()) {
        return {};
    }
    path.resize(length);
    return path;
}

bool setAutostart(bool enable) {
    if (enable) {
        const auto path = executablePath();
        return !path.empty() && setString(runKey, runValue, L"\"" + path + L"\"")
            && deleteRunValue(legacyRunValue);
    }
    return deleteRunValue(legacyRunValue) && deleteRunValue(runValue);
}

std::wstring loadUpdateSource() {
    auto source = readRegistryString(settingsKey, updateSource, RRF_RT_REG_SZ);
    if (source.empty()) {
        source = readRegistryString(legacySettingsKey, updateSource, RRF_RT_REG_SZ);
        if (!source.empty()) saveUpdateSource(source);
    }
    return source;
}

bool saveUpdateSource(const std::wstring& source) {
    return setString(settingsKey, updateSource, source);
}

bool registerPauseHotkey(HWND window, int id, UINT key) {
    if (!key) {
        return true;
    }
    const UINT flags = HIBYTE(key);
    const UINT modifiers = MOD_NOREPEAT | (flags & HOTKEYF_CONTROL ? MOD_CONTROL : 0) |
                           (flags & HOTKEYF_ALT ? MOD_ALT : 0) | (flags & HOTKEYF_SHIFT ? MOD_SHIFT : 0);
    if (modifiers == MOD_NOREPEAT) {
        return false;
    }
    return RegisterHotKey(window, id, modifiers, LOBYTE(key)) != FALSE;
}

bool editPreferences(HINSTANCE instance, HWND owner, Preferences& preferences) {
    INITCOMMONCONTROLSEX controls{sizeof(controls), ICC_HOTKEY_CLASS};
    InitCommonControlsEx(&controls);
    return DialogBoxParamW(instance, MAKEINTRESOURCEW(ID_SETTINGS_DIALOG), owner, settingsDialog,
                           reinterpret_cast<LPARAM>(&preferences)) == IDOK;
}

std::wstring appDataDirectory() {
    auto path = localAppDataDirectory();
    if (path.empty()) return {};
    path += L"\\PetCursor";
    return CreateDirectoryW(path.c_str(), nullptr) || GetLastError() == ERROR_ALREADY_EXISTS
        ? path : std::wstring{};
}

std::wstring logPath() {
    const auto directory = appDataDirectory();
    if (directory.empty()) return {};
    const auto path = directory + L"\\PetCursor.log";
    if (GetFileAttributesW(path.c_str()) == INVALID_FILE_ATTRIBUTES) {
        const auto root = localAppDataDirectory();
        if (!root.empty()) CopyFileW((root + L"\\CatCursor\\CatCursor.log").c_str(), path.c_str(), TRUE);
    }
    return path;
}

void logEvent(std::wstring_view message) {
    const auto path = logPath();
    if (path.empty()) {
        return;
    }
    HANDLE file = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) {
        return;
    }
    LARGE_INTEGER size{};
    if (GetFileSizeEx(file, &size) && size.QuadPart > 256 * 1024) {
        SetEndOfFile(file);
    }
    SetFilePointer(file, 0, nullptr, FILE_END);
    SYSTEMTIME time{};
    GetLocalTime(&time);
    wchar_t prefix[40]{};
    std::swprintf(prefix, std::size(prefix), L"%04u-%02u-%02u %02u:%02u:%02u ",
                  time.wYear, time.wMonth, time.wDay, time.wHour, time.wMinute, time.wSecond);
    const auto line = prefix + std::wstring(message) + L"\r\n";
    const int count = WideCharToMultiByte(CP_UTF8, 0, line.data(), static_cast<int>(line.size()), nullptr, 0, nullptr, nullptr);
    if (count > 0) {
        std::string bytes(count, '\0');
        WideCharToMultiByte(CP_UTF8, 0, line.data(), static_cast<int>(line.size()), bytes.data(), count, nullptr, nullptr);
        DWORD written;
        WriteFile(file, bytes.data(), static_cast<DWORD>(bytes.size()), &written, nullptr);
    }
    CloseHandle(file);
}
