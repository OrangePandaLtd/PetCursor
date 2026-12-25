#include "updates.h"
#include "resource.h"
#include "settings.h"

#include <commdlg.h>
#include <shellapi.h>
#include <winhttp.h>

#include <algorithm>
#include <array>
#include <cwctype>
#include <atomic>
#include <charconv>
#include <optional>
#include <string>
#include <string_view>
#include <thread>

namespace {
constexpr DWORD maxManifestBytes = 65536;
constexpr int selectFile = 1;
constexpr int checkAddress = 2;

struct Source {
    std::wstring location;
    int kind = 0;
};

struct Manifest {
    std::wstring url;
    std::wstring version;
    std::array<int, 3> revision{};
};

class HttpHandle {
public:
    explicit HttpHandle(HINTERNET handle) : handle_(handle) {}
    ~HttpHandle() { if (handle_) WinHttpCloseHandle(handle_); }
    HINTERNET get() const { return handle_; }

private:
    HINTERNET handle_;
};

bool parseHttps(const std::wstring& url, URL_COMPONENTS& parts) {
    parts = {};
    parts.dwStructSize = sizeof(parts);
    parts.dwHostNameLength = parts.dwUrlPathLength = parts.dwExtraInfoLength = parts.dwUserNameLength =
        parts.dwPasswordLength = static_cast<DWORD>(-1);
    const bool forbidden = std::any_of(url.begin(), url.end(), [](wchar_t ch) {
        return std::iswspace(ch) || ch == L'\\' || ch < 32;
    });
    return !url.empty() && !forbidden &&
           WinHttpCrackUrl(url.c_str(), 0, 0, &parts) && parts.nScheme == INTERNET_SCHEME_HTTPS &&
           parts.dwHostNameLength && !parts.dwUserNameLength && !parts.dwPasswordLength;
}

std::string readRemote(const std::wstring& url) {
    URL_COMPONENTS parts{};
    if (!parseHttps(url, parts)) {
        return {};
    }
    const auto userAgent = std::wstring(L"PetCursor/") + appVersion;
    const HttpHandle session(WinHttpOpen(userAgent.c_str(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                                         WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0));
    if (!session.get()) return {};
    WinHttpSetTimeouts(session.get(), 4000, 4000, 4000, 4000);
    const std::wstring server(parts.lpszHostName, parts.dwHostNameLength);
    const HttpHandle connection(WinHttpConnect(session.get(), server.c_str(), parts.nPort, 0));
    if (!connection.get()) return {};
    std::wstring path = parts.dwUrlPathLength ? std::wstring(parts.lpszUrlPath, parts.dwUrlPathLength) : L"/";
    if (parts.dwExtraInfoLength) {
        path.append(parts.lpszExtraInfo, parts.dwExtraInfoLength);
    }
    const HttpHandle request(WinHttpOpenRequest(connection.get(), L"GET", path.c_str(), nullptr,
                                              WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE));
    if (!request.get()) return {};
    DWORD redirectPolicy = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
    if (!WinHttpSetOption(request.get(), WINHTTP_OPTION_REDIRECT_POLICY, &redirectPolicy, sizeof(redirectPolicy)) ||
        !WinHttpSendRequest(request.get(), WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
        !WinHttpReceiveResponse(request.get(), nullptr)) {
        return {};
    }
    DWORD status{}, bytes = sizeof(status);
    if (!WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                             WINHTTP_HEADER_NAME_BY_INDEX, &status, &bytes, WINHTTP_NO_HEADER_INDEX) || status != 200) {
        return {};
    }
    std::string body;
    std::array<char, 4096> buffer{};
    const auto deadline = GetTickCount64() + 15000;
    while (body.size() <= maxManifestBytes && GetTickCount64() < deadline) {
        DWORD read{};
        if (!WinHttpReadData(request.get(), buffer.data(), static_cast<DWORD>(buffer.size()), &read)) return {};
        if (!read) return body;
        body.append(buffer.data(), read);
    }
    return {};
}

std::string readLocal(const std::wstring& path) {
    const HANDLE file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                                    FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return {};
    LARGE_INTEGER size{};
    std::string body;
    if (GetFileSizeEx(file, &size) && size.QuadPart > 0 && size.QuadPart <= maxManifestBytes) {
        body.resize(static_cast<std::size_t>(size.QuadPart));
        DWORD read{};
        if (!ReadFile(file, body.data(), static_cast<DWORD>(body.size()), &read, nullptr) || read != body.size()) {
            body.clear();
        }
    }
    CloseHandle(file);
    return body;
}

std::optional<Manifest> parseManifest(std::string_view text) {
    if (text.substr(0, 3) == "\xef\xbb\xbf") text.remove_prefix(3);
    const auto trim = [&] {
        const auto index = text.find_first_not_of(" \r\n\t");
        text.remove_prefix(index == text.npos ? text.size() : index);
    };
    const auto take = [&](char ch) {
        trim();
        if (text.empty() || text.front() != ch) return false;
        text.remove_prefix(1);
        return true;
    };
    const auto string = [&]() -> std::optional<std::string_view> {
        if (!take('"')) return {};
        const auto end = text.find('"');
        if (end == text.npos) return {};
        const auto value = text.substr(0, end);
        text.remove_prefix(end + 1);
        if (value.find_first_of("\\\r\n\t") != value.npos || value.find('\0') != value.npos) return {};
        return value;
    };
    std::string_view version, url;
    if (!take('{')) return {};
    do {
        const auto key = string();
        if (!key || !take(':')) return {};
        const auto value = string();
        if (!value) return {};
        if (*key == "version") version = *value;
        else if (*key == "url") url = *value;
    } while (take(','));
    if (!take('}')) return {};
    trim();
    if (!text.empty() || version.empty() || url.empty() || url.size() > 4096) return {};
    Manifest manifest;
    manifest.version.assign(version.begin(), version.end());
    manifest.url.assign(url.begin(), url.end());
    URL_COMPONENTS parts{};
    if (!parseHttps(manifest.url, parts)) return {};
    for (std::size_t i = 0; i < manifest.revision.size(); ++i) {
        const char* end = version.data() + version.size();
        const auto parsed = std::from_chars(version.data(), end, manifest.revision[i]);
        if (parsed.ec != std::errc{} || manifest.revision[i] < 0 ||
            (i + 1 == manifest.revision.size() ? parsed.ptr != end : parsed.ptr == end || *parsed.ptr != '.')) {
            return {};
        }
        if (parsed.ptr != end) {
            version.remove_prefix(static_cast<std::size_t>(parsed.ptr - version.data() + 1));
        }
    }
    return manifest;
}

INT_PTR CALLBACK updateDialog(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_INITDIALOG) {
        auto& source = *reinterpret_cast<Source*>(lparam);
        SetWindowLongPtrW(window, DWLP_USER, lparam);
        SendDlgItemMessageW(window, IDC_PC_UPDATE_URL, EM_SETLIMITTEXT, 4096, 0);
        SetDlgItemTextW(window, IDC_PC_UPDATE_URL, source.location.c_str());
        return TRUE;
    }
    if (message != WM_COMMAND) return FALSE;
    auto& source = *reinterpret_cast<Source*>(GetWindowLongPtrW(window, DWLP_USER));
    switch (LOWORD(wparam)) {
    case IDC_PC_UPDATE_FILE: {
        std::array<wchar_t, 32768> path{};
        OPENFILENAMEW picker{};
        picker.lStructSize = sizeof(picker);
        picker.hwndOwner = window;
        picker.lpstrFilter = L"Манифест обновлений (*.json)\0*.json\0\0";
        picker.lpstrFile = path.data();
        picker.nMaxFile = static_cast<DWORD>(path.size());
        picker.Flags = OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR;
        if (GetOpenFileNameW(&picker)) {
            source = {path.data(), selectFile};
            EndDialog(window, IDOK);
        }
        return TRUE;
    }
    case IDOK: {
        std::array<wchar_t, 4097> url{};
        GetDlgItemTextW(window, IDC_PC_UPDATE_URL, url.data(), static_cast<int>(url.size()));
        URL_COMPONENTS parts{};
        if (!parseHttps(url.data(), parts)) {
            MessageBoxW(window, L"Введи HTTPS-адрес манифеста обновлений.", L"PetCursor", MB_OK | MB_ICONWARNING);
            return TRUE;
        }
        source = {url.data(), checkAddress};
        saveUpdateSource(source.location);
        EndDialog(window, IDOK);
        return TRUE;
    }
    case IDCANCEL:
        EndDialog(window, IDCANCEL);
        return TRUE;
    default:
        return FALSE;
    }
}
}

struct UpdateChecker::Result {
    std::optional<Manifest> manifest;
    std::atomic<bool> done{false};
};

void UpdateChecker::start(HINSTANCE instance, HWND owner) {
    if (busy()) {
        MessageBoxW(owner, L"Проверка обновлений уже идёт.", L"PetCursor", MB_OK | MB_ICONINFORMATION);
        return;
    }
    Source source{loadUpdateSource()};
    if (DialogBoxParamW(instance, MAKEINTRESOURCEW(ID_UPDATE_DIALOG), owner, updateDialog,
                        reinterpret_cast<LPARAM>(&source)) != IDOK) {
        return;
    }
    result_ = std::make_shared<Result>();
    try {
        std::thread([result = result_, source = std::move(source)] {
            try {
                const auto contents = source.kind == selectFile ? readLocal(source.location) : readRemote(source.location);
                result->manifest = parseManifest(contents);
            } catch (...) {}
            result->done.store(true, std::memory_order_release);
        }).detach();
    } catch (...) {
        result_.reset();
        logEvent(L"Не удалось запустить проверку обновлений.");
        MessageBoxW(owner, L"Не удалось запустить проверку обновлений.", L"PetCursor", MB_OK | MB_ICONWARNING);
    }
}

bool UpdateChecker::resultReady() const {
    return result_ && result_->done.load(std::memory_order_acquire);
}

void UpdateChecker::displayResult(HWND owner) {
    if (!resultReady()) return;
    const auto result = std::move(result_);
    if (!result->manifest) {
        logEvent(L"Манифест обновлений недоступен или некорректен.");
        MessageBoxW(owner, L"Не удалось прочитать манифест. Нужны поля version и url с HTTPS-ссылкой.",
                    L"Обновления PetCursor", MB_OK | MB_ICONWARNING);
        return;
    }
    const auto& manifest = *result->manifest;
    constexpr std::array current{1, 1, 0};
    if (manifest.revision <= current) {
        MessageBoxW(owner, L"Установлена актуальная версия.", L"Обновления PetCursor", MB_OK | MB_ICONINFORMATION);
    } else {
        const auto message = L"Доступна версия " + manifest.version + L". Открыть ссылку в браузере?\n\n" + manifest.url;
        if (MessageBoxW(owner, message.c_str(), L"Обновления PetCursor",
                        MB_YESNO | MB_ICONINFORMATION | MB_DEFBUTTON2) == IDYES) {
            ShellExecuteW(owner, L"open", manifest.url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        }
    }
}
