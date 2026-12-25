#pragma once

#include <windows.h>
#include <memory>

// Replacing a shared system cursor survives a process crash. Keep a second
// process alive to reload the user's cursor scheme if this one exits abruptly.
class SystemArrow {
public:
    explicit SystemArrow(HANDLE appLease) : appLease_(appLease) {}
    ~SystemArrow() { setHidden(false); }

    bool setHidden(bool hide);
    bool hidden() const { return hidden_; }
    bool watchdogAlive() const;

    static bool restoreScheme();
    static int watch(int argc, wchar_t** argv);

private:
    struct CloseHandleDeleter {
        void operator()(HANDLE handle) const { CloseHandle(handle); }
    };
    using Handle = std::unique_ptr<void, CloseHandleDeleter>;

    bool startWatchdog();

    HANDLE appLease_;
    Handle restoreNeeded_{CreateEventW(nullptr, TRUE, FALSE, nullptr)};
    Handle ready_;
    Handle watchdog_;
    bool hidden_ = false;
};
