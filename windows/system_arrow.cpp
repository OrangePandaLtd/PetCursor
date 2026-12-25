#include "system_arrow.h"

#include <array>
#include <cstddef>
#include <cstdint>
#include <cwchar>
#include <limits>
#include <string>
#include <vector>

bool SystemArrow::restoreScheme() {
    return SystemParametersInfoW(SPI_SETCURSORS, 0, nullptr, 0) != FALSE;
}

bool SystemArrow::watchdogAlive() const {
    return watchdog_ && WaitForSingleObject(watchdog_.get(), 0) == WAIT_TIMEOUT;
}

bool SystemArrow::setHidden(bool hide) {
    if (hide == hidden_) {
        return true;
    }
    if (!hide) {
        if (!restoreScheme()) {
            return false;
        }
        ResetEvent(restoreNeeded_.get());
        hidden_ = false;
        return true;
    }
    if (!restoreNeeded_ || !startWatchdog() || !SetEvent(restoreNeeded_.get())) {
        return false;
    }

    constexpr int side = 32;
    std::array<BYTE, side * side / 8> andMask;
    std::array<BYTE, side * side / 8> xorMask{};
    andMask.fill(0xff);
    auto cursor = CreateCursor(GetModuleHandleW(nullptr), 0, 0, side, side, andMask.data(), xorMask.data());
    constexpr DWORD normalSelect = 32512; // OCR_NORMAL
    if (!cursor || !SetSystemCursor(cursor, normalSelect)) {
        ResetEvent(restoreNeeded_.get());
        return false;
    }
    hidden_ = true;
    return true;
}

bool SystemArrow::startWatchdog() {
    if (watchdogAlive()) {
        return WaitForSingleObject(ready_.get(), 0) == WAIT_OBJECT_0;
    }
    ready_.reset(CreateEventW(nullptr, TRUE, FALSE, nullptr));
    if (!ready_) {
        return false;
    }
    auto currentProcess = GetCurrentProcess();
    const std::array<HANDLE, 4> source{currentProcess, appLease_, ready_.get(), restoreNeeded_.get()};
    std::array<HANDLE, source.size()> inherited{};
    std::array<Handle, source.size()> duplicates;
    for (std::size_t i = 0; i < source.size(); ++i) {
        if (!DuplicateHandle(currentProcess, source[i], currentProcess, &inherited[i], 0, TRUE,
                             DUPLICATE_SAME_ACCESS)) {
            return false;
        }
        duplicates[i].reset(inherited[i]);
    }

    std::wstring executable(32768, L'\0');
    const auto length = GetModuleFileNameW(nullptr, executable.data(), static_cast<DWORD>(executable.size()));
    if (length == 0 || length >= executable.size()) {
        return false;
    }
    executable.resize(length);
    auto command = L"\"" + executable + L"\" --cursor-watchdog";
    for (HANDLE handle : inherited) {
        command += L" " + std::to_wstring(reinterpret_cast<std::uintptr_t>(handle));
    }

    SIZE_T attributeBytes{};
    InitializeProcThreadAttributeList(nullptr, 1, 0, &attributeBytes);
    std::vector<std::byte> storage(attributeBytes);
    auto attributes = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
    if (attributeBytes == 0 || !InitializeProcThreadAttributeList(attributes, 1, 0, &attributeBytes)) {
        return false;
    }
    STARTUPINFOEXW startup{};
    startup.StartupInfo.cb = sizeof(startup);
    startup.lpAttributeList = attributes;
    PROCESS_INFORMATION child{};
    const bool started = UpdateProcThreadAttribute(attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                                                    inherited.data(), sizeof(inherited), nullptr, nullptr) &&
                         CreateProcessW(executable.c_str(), command.data(), nullptr, nullptr, TRUE,
                                        EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW, nullptr, nullptr,
                                        &startup.StartupInfo, &child);
    DeleteProcThreadAttributeList(attributes);
    if (!started) {
        return false;
    }
    const Handle childThread(child.hThread);
    watchdog_.reset(child.hProcess);
    const HANDLE waitFor[]{ready_.get(), watchdog_.get()};
    return WaitForMultipleObjects(2, waitFor, FALSE, 1500) == WAIT_OBJECT_0;
}

int SystemArrow::watch(int argc, wchar_t** argv) {
    if (argc != 6) {
        return 1;
    }
    std::array<Handle, 4> handles;
    for (std::size_t i = 0; i < handles.size(); ++i) {
        wchar_t* end = nullptr;
        const auto value = std::wcstoull(argv[i + 2], &end, 10);
        if (end == argv[i + 2] || *end != L'\0' || value == 0 ||
            value >= std::numeric_limits<std::uintptr_t>::max()) {
            return 1;
        }
        handles[i].reset(reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(value)));
    }
    // handles[1] keeps the single-instance lease alive through restoration.
    if (!SetEvent(handles[2].get()) || WaitForSingleObject(handles[0].get(), INFINITE) != WAIT_OBJECT_0) {
        return 1;
    }
    if (WaitForSingleObject(handles[3].get(), 0) == WAIT_OBJECT_0) {
        return restoreScheme() ? 0 : 1;
    }
    return 0;
}
