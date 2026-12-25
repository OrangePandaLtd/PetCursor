#pragma once

#include <windows.h>
#include <commctrl.h>

#include <string>
#include <string_view>

enum class CursorMode { normal, dynamic, precise };

enum SoundCategory : unsigned {
    soundPaws = 1,
    soundMotion = 2,
    soundVoice = 4,
    soundRest = 8,
    soundShake = 16,
    allSounds = soundPaws | soundMotion | soundVoice | soundRest | soundShake,
};

struct Preferences {
    static Preferences load();
    bool save() const;

    std::wstring character = L"black";
    int size = 64;
    int opacity = 100;
    bool sound = true;
    int volume = 70;
    unsigned soundCategories = allSounds;
    int pawsVolume = 100;
    int motionVolume = 100;
    int voiceVolume = 100;
    int restVolume = 100;
    int shakeVolume = 100;
    int sleepAfter = 30;
    int sensitivity = 100;
    int speed = 100;
    int distance = 100;
    CursorMode cursor = CursorMode::normal;
    UINT hotkey = 'P' | (HOTKEYF_CONTROL | HOTKEYF_ALT) << 8;
    bool energySaver = false;
    bool personality = true;
    bool startup = false;
    bool pauseGames = false;
    bool pauseSharing = false;
    bool pauseVideo = true;
    std::wstring excludedApps;
    bool night = false;
    int nightStart = 22;
    int nightEnd = 7;
    bool powerEvents = true;
    bool typingEvents = false;
};

std::wstring appDataDirectory();
std::wstring executablePath();
std::wstring logPath();
void logEvent(std::wstring_view message);
bool setAutostart(bool enable);
std::wstring loadUpdateSource();
bool saveUpdateSource(const std::wstring& source);
bool registerPauseHotkey(HWND window, int id, UINT key);
bool editPreferences(HINSTANCE instance, HWND owner, Preferences& preferences);
