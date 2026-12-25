#include "live.h"
#include "sprite.h"
#include <dcomp.h>
#include <wrl/client.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <WebView2.h>

#include <algorithm>
#include <climits>
#include <cmath>
#include <cstring>
#include <cwchar>
#include <new>
#include <optional>
#include <string_view>
#include <utility>

#ifdef __MINGW32__
// The SDK header uses MSVC's UUID attributes. MinGW requires template declarations.
__CRT_UUID_DECL(ICoreWebView2Environment3, 0x80a22ae3, 0xbe7c, 0x4ce2, 0xaf, 0xe1, 0x5a, 0x50, 0x05, 0x6c, 0xde, 0xeb);
__CRT_UUID_DECL(ICoreWebView2Controller, 0x4d00c0d1, 0x9434, 0x4eb6, 0x80, 0x78, 0x86, 0x97, 0xa5, 0x60, 0x33, 0x4f);
__CRT_UUID_DECL(ICoreWebView2Controller2, 0xc979903e, 0xd4ca, 0x4228, 0x92, 0xeb, 0x47, 0xee, 0x3f, 0xa9, 0x6e, 0xab);
#ifdef __ICoreWebView2_19_INTERFACE_DEFINED__
__CRT_UUID_DECL(ICoreWebView2_19, 0x6921f954, 0x79b0, 0x437f, 0xa9, 0x97, 0xc8, 0x58, 0x11, 0x89, 0x7c, 0x68);
#endif
__CRT_UUID_DECL(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler, 0x4e8a3389, 0xc9d8, 0x4bd2, 0xb6, 0xb5, 0x12, 0x4f, 0xee, 0x6c, 0xc1, 0x4d);
__CRT_UUID_DECL(ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler, 0x02fab84b, 0x1428, 0x4fb7, 0xad, 0x45, 0x1b, 0x2e, 0x64, 0x73, 0x61, 0x84);
__CRT_UUID_DECL(ICoreWebView2NavigationStartingEventHandler, 0x9adbe429, 0xf36d, 0x432b, 0x9d, 0xdc, 0xf8, 0x88, 0x1f, 0xbd, 0x76, 0xe3);
__CRT_UUID_DECL(ICoreWebView2NavigationCompletedEventHandler, 0xd33a35bf, 0x1c49, 0x4f98, 0x93, 0xab, 0x00, 0x6e, 0x05, 0x33, 0xfe, 0x1c);
__CRT_UUID_DECL(ICoreWebView2ProcessFailedEventHandler, 0x79e0aea4, 0x990b, 0x42d9, 0xaa, 0x1d, 0x0f, 0xcc, 0x2e, 0x5b, 0xc7, 0xf1);
__CRT_UUID_DECL(ICoreWebView2ExecuteScriptCompletedHandler, 0x49511172, 0xcc67, 0x4bca, 0x99, 0x23, 0x13, 0x71, 0x12, 0xf4, 0xc4, 0xcc);
__CRT_UUID_DECL(ICoreWebView2WebResourceRequestedEventHandler, 0xab00b74c, 0x15f1, 0x4646, 0x80, 0xe8, 0xe7, 0x63, 0x41, 0xd2, 0x5d, 0x71);
#endif

namespace {

using Microsoft::WRL::ComPtr;

constexpr wchar_t className[] = L"PetCursor.LiveOverlay";
constexpr wchar_t livePage[] = L"https://petcursor.local/live.html";
constexpr wchar_t engineScript[] = L"https://petcursor.local/engine.js";
constexpr wchar_t liveScript[] = L"https://petcursor.local/live.js";
constexpr DWORD startupTimeout = 15000;
constexpr DWORD frameTimeout = 500;
constexpr DWORD hiddenMemoryDelay = 10000;

constexpr int overlayExtent(int size) {
    // Protocol 3 follows the pet when the canvas is narrower than 3 * size.
    return 2 * ((size * 9 + 7) / 8);
}

struct ResourceBytes {
    const BYTE* data;
    DWORD size;
};

ResourceBytes resourceBytes(HINSTANCE instance, WORD id) {
    const auto resource = FindResourceW(instance, MAKEINTRESOURCEW(id), RT_RCDATA);
    const auto handle = resource ? LoadResource(instance, resource) : nullptr;
    if (!handle) {
        return {};
    }
    return {static_cast<const BYTE*>(LockResource(handle)), SizeofResource(instance, resource)};
}

HMODULE loadWebView2(HINSTANCE instance, const std::wstring& directory) {
#if defined(_M_ARM64) || defined(__aarch64__)
    constexpr wchar_t filename[] = L"\\WebView2Loader-arm64.dll";
#elif defined(_M_IX86) || defined(__i386__)
    constexpr wchar_t filename[] = L"\\WebView2Loader-x86.dll";
#else
    constexpr wchar_t filename[] = L"\\WebView2Loader-x64.dll";
#endif
    const auto source = resourceBytes(instance, ID_WEBVIEW_LOADER);
    if (!source.data) {
        return nullptr;
    }
    const auto path = directory + filename;
    DeleteFileW(path.c_str());
    const auto file = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
                                 FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    if (file == INVALID_HANDLE_VALUE) {
        return nullptr;
    }
    DWORD written{};
    const bool ok = WriteFile(file, source.data, source.size, &written, nullptr) && written == source.size;
    CloseHandle(file);
    // Keep the official loader mapped for the process lifetime because startup is asynchronous.
    return ok ? LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32) : nullptr;
}

template<typename Interface, typename Function, typename... Args>
class Callback final : public Interface {
public:
    explicit Callback(Function function) : function_(std::move(function)) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid, void** object) override {
        if (!object) {
            return E_POINTER;
        }
        *object = nullptr;
        if (iid != __uuidof(IUnknown) && iid != __uuidof(Interface)) {
            return E_NOINTERFACE;
        }
        *object = static_cast<Interface*>(this);
        AddRef();
        return S_OK;
    }

    ULONG STDMETHODCALLTYPE AddRef() override {
        return static_cast<ULONG>(InterlockedIncrement(&references_));
    }

    ULONG STDMETHODCALLTYPE Release() override {
        const auto left = InterlockedDecrement(&references_);
        if (left == 0) {
            delete this;
        }
        return static_cast<ULONG>(left);
    }

    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override {
        return function_(args...);
    }

private:
    LONG references_ = 1;
    Function function_;
};

template<typename Interface, typename... Args, typename Function>
ComPtr<Interface> handler(Function function) {
    ComPtr<Interface> result;
    result.Attach(new (std::nothrow) Callback<Interface, Function, Args...>(std::move(function)));
    return result;
}

LRESULT CALLBACK overlayProcedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    switch (message) {
    case WM_NCHITTEST:
        return HTTRANSPARENT;
    case WM_MOUSEACTIVATE:
        return MA_NOACTIVATE;
    case WM_ERASEBKGND:
        return 1;
    default:
        return DefWindowProcW(window, message, wparam, lparam);
    }
}

const wchar_t* eventName(LiveEvent event) {
    switch (event) {
    case LiveEvent::reset: return L"\"reset\"";
    case LiveEvent::left: return L"\"left\"";
    case LiveEvent::right: return L"\"right\"";
    case LiveEvent::both: return L"\"both\"";
    case LiveEvent::up: return L"\"up\"";
    case LiveEvent::wheel: return L"\"wheel\"";
    case LiveEvent::volume: return L"\"volume\"";
    case LiveEvent::typing: return L"\"typing\"";
    case LiveEvent::lowBattery: return L"\"lowBattery\"";
    case LiveEvent::charging: return L"\"charging\"";
    case LiveEvent::returned: return L"\"return\"";
    case LiveEvent::file: return L"\"file\"";
    }
    return L"null";
}

UINT windowDpi(HWND window) {
    const auto dpi = GetDpiForWindow(window);
    return dpi ? dpi : USER_DEFAULT_SCREEN_DPI;
}

std::wstring scriptFor(POINT point, POINT topLeft, int physicalExtent, UINT dpi, int extent, int size,
                       const wchar_t* coat, int buttons, bool busy, const Preferences& settings,
                       CursorMode cursor, bool reducedMotion, int edgeX, int edgeY, const std::vector<LiveInput>& events) {
    std::wstring script = L"window.renderPet({x:" + std::to_wstring(point.x);
    script += L",y:" + std::to_wstring(point.y);
    script += L",nativeAnchor:true,centerX:" + std::to_wstring(topLeft.x + physicalExtent / 2.0);
    script += L",centerY:" + std::to_wstring(topLeft.y + physicalExtent / 2.0);
    script += L",unitsPerPoint:" + std::to_wstring(static_cast<double>(dpi) / USER_DEFAULT_SCREEN_DPI);
    script += L",width:" + std::to_wstring(extent);
    script += L",height:" + std::to_wstring(extent);
    script += L",size:" + std::to_wstring(size);
    script += L",coat:'";
    script += coat;
    script += L"',buttons:" + std::to_wstring(buttons);
    script += cursor == CursorMode::dynamic ? L",marker:true" : L",marker:false";
    script += L",protocolVersion:3,edgeX:" + std::to_wstring(edgeX) + L",edgeY:" + std::to_wstring(edgeY);
    script += L",settings:{sleepSeconds:" + std::to_wstring(settings.sleepAfter);
    script += L",sensitivity:" + std::to_wstring(settings.sensitivity / 100.0);
    script += L",speed:" + std::to_wstring(settings.speed / 100.0);
    script += L",distance:" + std::to_wstring(settings.distance / 100.0);
    script += cursor == CursorMode::precise ? L",precise:true" : L",precise:false";
    script += reducedMotion ? L",reducedMotion:true" : L",reducedMotion:false";
    script += settings.personality ? L",personality:true}" : L",personality:false}";
    script += busy ? L",busy:true" : L",busy:false";
    script += L",events:[";
    for (const auto input : events) {
        if (input.event == LiveEvent::left || input.event == LiveEvent::right || input.event == LiveEvent::both) {
            script += L"{press:";
            script += eventName(input.event);
            script += L",x:" + std::to_wstring(input.pressPoint.x);
            script += L",y:" + std::to_wstring(input.pressPoint.y) + L"}";
        } else if (input.event == LiveEvent::wheel && input.wheelDelta != 0) {
            script += L"{wheel:" + std::to_wstring(input.wheelDelta) + L"}";
        } else {
            script += eventName(input.event);
        }
        script += L",";
    }
    if (!events.empty()) {
        script.pop_back();
    }
    script += L"]})";
    return script;
}

struct LiveFrame {
    SoundCue sound;
    struct Center {
        double x;
        double y;

        static Center at(POINT point) { return {static_cast<double>(point.x), static_cast<double>(point.y)}; }
    };
    std::optional<Center> anchor;
    double opacity;
    int frameRate = 24;
};

bool readNumber(const wchar_t*& field, wchar_t separator, double& number) {
    wchar_t* end{};
    number = std::wcstod(field, &end);
    if (end == field || *end != separator || !std::isfinite(number)) {
        return false;
    }
    field = end + 1;
    return true;
}

std::optional<LiveFrame> readFrame(const wchar_t* json) {
    if (!json || json[0] != L'"') {
        return {};
    }
    const auto separator = std::wcschr(json + 1, L'|');
    if (!separator) {
        return {};
    }
    LiveFrame frame{soundCueFor({json + 1, static_cast<std::size_t>(separator - json - 1)}), {}, 0};
    const auto* field = separator + 1;
    if (field[0] == L'|' && field[1] == L'|') {
        field += 2;
    } else {
        double x{}, y{};
        if (!readNumber(field, L'|', x) || !readNumber(field, L'|', y) ||
            x < LONG_MIN || x > LONG_MAX || y < LONG_MIN || y > LONG_MAX) {
            return {};
        }
        frame.anchor = LiveFrame::Center{x, y};
    }
    wchar_t* end{};
    frame.opacity = std::wcstod(field, &end);
    if (end == field || !std::isfinite(frame.opacity) || frame.opacity < 0 || frame.opacity > 1) {
        return {};
    }
    if (*end == L'|') {
        const auto* last = std::wcschr(++end, L'"');
        if (!last || last[1] != L'\0') {
            return {};
        }
        const std::wstring_view state(end, last - end);
        if (state == L"sleep") frame.frameRate = 10;
        else if (state == L"sit" || state == L"lieDown") frame.frameRate = 15;
        else if (state == L"idle") frame.frameRate = 24;
        else frame.frameRate = 120;
    } else if (*end != L'"' || end[1] != L'\0') {
        return {};
    }
    return frame;
}

void drawMarker(SpriteSurface& surface, int extent, double scale, double opacity, bool precise) {
    const int center = extent / 2;
    auto* pixels = surface.pixels();
    const auto coverage = [](double radius, double distance) {
        return std::clamp(radius - distance + 0.5, 0.0, 1.0);
    };
    for (int y = 0; y < extent; ++y) {
        for (int x = 0; x < extent; ++x) {
            if (precise) {
                const int dx = std::abs(x - center), dy = std::abs(y - center);
                const int arm = static_cast<int>(std::ceil(scale * 3));
                *pixels++ = (dx == 0 && dy <= arm) || (dy == 0 && dx <= arm) ? 0xffffffff
                    : ((dx <= 1 && dy <= arm + 1) || (dy <= 1 && dx <= arm + 1)) ? 0xff202020 : 0;
                continue;
            }
            const double distance = std::hypot(x - center, y - center);
            const double alpha = 1 - (1 - 0.10 * opacity * coverage(7.5 * scale, distance)) *
                                     (1 - 0.18 * opacity * coverage(6.0 * scale, distance)) *
                                     (1 - 0.32 * opacity * coverage(4.5 * scale, distance));
            const auto a = static_cast<SpritePixel>(std::lround(alpha * 255));
            const auto gray = static_cast<SpritePixel>(std::lround(alpha * 60));
            const auto blue = static_cast<SpritePixel>(std::lround(alpha * 58));
            *pixels++ = (a << 24) | (gray << 16) | (gray << 8) | blue;
        }
    }
}

} // namespace

class LiveOverlay::State : public std::enable_shared_from_this<State> {
public:
    explicit State(HINSTANCE instance) : instance_(instance), startedAt_(GetTickCount64()) {}

    ~State() {
        if (composition_) {
            composition_->put_RootVisualTarget(nullptr);
        }
        if (controller_) {
            controller_->Close();
        }
        if (device_) {
            device_->Commit();
        }
        if (markerWindow_) {
            DestroyWindow(markerWindow_);
        }
        if (window_) {
            DestroyWindow(window_);
        }
    }

    bool start() {
        const auto directory = appDataDirectory();
        static HMODULE module{};
        if (!module && !directory.empty()) {
            module = loadWebView2(instance_, directory);
        }
        if (!module) {
            failure_ = L"Не удалось загрузить WebView2Loader.";
            return false;
        }

        // GetProcAddress returns the untyped FARPROC. Copy the Windows ABI function pointer.
        const auto address = GetProcAddress(module, "CreateCoreWebView2EnvironmentWithOptions");
        if (!address) {
            return false;
        }
        decltype(&CreateCoreWebView2EnvironmentWithOptions) create;
        static_assert(sizeof(create) == sizeof(address));
        std::memcpy(&create, &address, sizeof(create));

        const auto callback = handler<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
                                      HRESULT, ICoreWebView2Environment*>(
            [weak = weak_from_this()](HRESULT result, ICoreWebView2Environment* environment) {
                if (const auto state = weak.lock()) {
                    if (!state->failed_ && (FAILED(result) || !environment || !state->createController(environment))) {
                        state->fail(L"Не удалось создать среду WebView2.");
                    }
                }
                return S_OK;
            });
        const auto userData = directory + L"\\WebView2";
        return callback && SUCCEEDED(create(nullptr, userData.c_str(), nullptr, callback.Get()));
    }

    bool acceptsInput() const { return pageReady_ && !failed_; }

    bool failed() const { return failed_; }
    int frameRate() const { return frameRate_; }
    const wchar_t* failure() const { return failure_; }
    bool ready() const { return everReady_; }
    FrameMetrics metrics() const { return metrics_; }

    bool draw(POINT point, const wchar_t* coat, int buttons, bool busy, const Preferences& settings,
              CursorMode cursor, bool reducedMotion, int edgeX, int edgeY, std::vector<LiveInput>& events) {
        const auto now = GetTickCount64();
        if (!pageReady_) {
            if (!failed_ && now - startedAt_ >= startupTimeout) {
                fail(L"WebView2 не загрузился вовремя.");
            }
            return false;
        }
        if (pending_ && now - submittedAt_ >= frameTimeout) {
            fail(L"WebView2 не вернул кадр вовремя.");
        }
        if (failed_) {
            return false;
        }
        if (hiddenAt_) {
            hiddenAt_.reset();
            setLowMemory(false);
        }
        pointer_ = point;
        cursorMode_ = cursor;
        if (!pending_) {
            const int size = settings.size;
            const int extent = overlayExtent(size);
            if (settings.opacity != opacity_) {
                if (FAILED(opacityEffect_->SetOpacity(settings.opacity / 100.0f)) || FAILED(device_->Commit())) {
                    fail(L"Не удалось выставить прозрачность WebView2.");
                    return false;
                }
                opacity_ = settings.opacity;
            }
            const auto center = anchor_.value_or(LiveFrame::Center::at(point));
            auto dpi = windowDpi(window_);
            if (!position(center, MulDiv(extent, dpi, USER_DEFAULT_SCREEN_DPI))) {
                fail(L"Не удалось обновить окно WebView2.");
                return false;
            }
            // Moving across monitors can change the DPI of the WebView window.
            dpi = windowDpi(window_);
            if (!position(center, MulDiv(extent, dpi, USER_DEFAULT_SCREEN_DPI)) ||
                !submit(scriptFor(point, topLeft_, extent_, dpi, extent, size, coat, buttons, busy, settings, cursor, reducedMotion, edgeX, edgeY, events),
                        point, now)) {
                fail(L"Не удалось обновить окно WebView2.");
                return false;
            }
            events.clear();
        }
        if (frameReady_ && !IsWindowVisible(window_)) {
            ShowWindow(window_, SW_SHOWNOACTIVATE);
        }
        if (!presentMarker(visibleMarkerOpacity())) {
            fail(L"Не удалось обновить метку курсора.");
            return false;
        }
        return frameReady_;
    }

    void hide() {
        if (window_) {
            ShowWindow(window_, SW_HIDE);
        }
        presentMarker(0);
        anchor_.reset();
        markerOpacity_ = 0;
        frameReady_ = false;
        sound_ = SoundCue::none;
        ++generation_;
        if (!hiddenAt_) hiddenAt_ = GetTickCount64();
    }

    void trimWhenHidden() {
        if (pageReady_ && !pending_ && hiddenAt_ && GetTickCount64() - *hiddenAt_ >= hiddenMemoryDelay) {
            setLowMemory(true);
        }
    }

    SoundCue takeSound() { return std::exchange(sound_, SoundCue::none); }

private:
    void setLowMemory(bool low) {
#ifdef __ICoreWebView2_19_INTERFACE_DEFINED__
        if (!memoryTarget_ || lowMemory_ == low) return;
        const auto level = low ? COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                               : COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL;
        if (SUCCEEDED(memoryTarget_->put_MemoryUsageTargetLevel(level))) lowMemory_ = low;
#else
        (void)low;
#endif
    }

    void fail(const wchar_t* message) {
        failed_ = true;
        failure_ = message;
    }

    double visibleMarkerOpacity() const {
        if (!frameReady_) return 0;
        if (cursorMode_ == CursorMode::precise) return 1;
        return cursorMode_ == CursorMode::dynamic && anchor_ ? markerOpacity_ * opacity_ / 100.0 : 0;
    }

    bool createController(ICoreWebView2Environment* environment) {
        environment_ = environment;
        ComPtr<ICoreWebView2Environment3> compositionEnvironment;
        if (FAILED(environment_.As(&compositionEnvironment))) {
            return false;
        }
        // The layered style forwards clicks while only the composition tree supplies pixels.
        WNDCLASSW info{};
        info.hInstance = instance_;
        info.lpfnWndProc = overlayProcedure;
        info.lpszClassName = className;
        if ((!RegisterClassW(&info) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) ||
            !(window_ = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST |
                                        WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_NOREDIRECTIONBITMAP,
                                        className, className, WS_POPUP, 0, 0, 1, 1,
                                        nullptr, nullptr, instance_, nullptr)) ||
            !SetLayeredWindowAttributes(window_, 0, 255, LWA_ALPHA) ||
            FAILED(DCompositionCreateDevice2(nullptr, IID_PPV_ARGS(&device_))) ||
            FAILED(device_->CreateTargetForHwnd(window_, TRUE, &target_)) ||
            FAILED(device_->CreateVisual(&visual_)) ||
            FAILED(device_->CreateEffectGroup(&opacityEffect_)) ||
            FAILED(visual_->SetEffect(opacityEffect_.Get())) ||
            FAILED(target_->SetRoot(visual_.Get())) ||
            FAILED(device_->Commit())) {
            return false;
        }

        const auto callback = handler<ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler,
                                      HRESULT, ICoreWebView2CompositionController*>(
            [weak = weak_from_this()](HRESULT result, ICoreWebView2CompositionController* composition) {
                if (const auto state = weak.lock()) {
                    if (!state->failed_ && (FAILED(result) || !composition || !state->configure(composition))) {
                        state->fail(L"Не удалось создать контроллер WebView2.");
                    }
                } else if (composition) {
                    ComPtr<ICoreWebView2Controller> controller;
                    if (SUCCEEDED(composition->QueryInterface(IID_PPV_ARGS(&controller)))) {
                        controller->Close();
                    }
                }
                return S_OK;
            });
        return callback && SUCCEEDED(compositionEnvironment->CreateCoreWebView2CompositionController(
            window_, callback.Get()));
    }

    bool configure(ICoreWebView2CompositionController* composition) {
        composition_ = composition;
        ComPtr<ICoreWebView2Controller2> transparentController;
        ComPtr<ICoreWebView2Settings> settings;
        if (FAILED(composition_->QueryInterface(IID_PPV_ARGS(&controller_))) ||
            FAILED(controller_.As(&transparentController)) ||
            FAILED(transparentController->put_DefaultBackgroundColor({0, 0, 0, 0})) ||
            FAILED(controller_->get_CoreWebView2(&web_)) ||
            FAILED(web_->get_Settings(&settings)) ||
            FAILED(settings->put_AreDevToolsEnabled(FALSE)) ||
            FAILED(settings->put_AreDefaultContextMenusEnabled(FALSE)) ||
            FAILED(settings->put_AreDefaultScriptDialogsEnabled(FALSE)) ||
            FAILED(settings->put_IsWebMessageEnabled(FALSE)) ||
            FAILED(settings->put_IsStatusBarEnabled(FALSE)) ||
            FAILED(composition_->put_RootVisualTarget(visual_.Get())) ||
            FAILED(device_->Commit()) ||
            !registerPage()) {
            return false;
        }
#ifdef __ICoreWebView2_19_INTERFACE_DEFINED__
        web_.As(&memoryTarget_);
#endif
        POINT point{};
        return GetCursorPos(&point) && position(LiveFrame::Center::at(point), 1) &&
               SUCCEEDED(controller_->put_IsVisible(TRUE)) && SUCCEEDED(web_->Navigate(livePage));
    }

    bool registerPage() {
        const auto request = handler<ICoreWebView2WebResourceRequestedEventHandler,
                                     ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs*>(
            [weak = weak_from_this()](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
                const auto state = weak.lock();
                return state ? state->serveResource(args) : E_ABORT;
            });
        const auto starting = handler<ICoreWebView2NavigationStartingEventHandler,
                                      ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs*>(
            [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
                LPWSTR uri{};
                const bool allowed = SUCCEEDED(args->get_Uri(&uri)) && uri && std::wcscmp(uri, livePage) == 0;
                CoTaskMemFree(uri);
                return allowed ? S_OK : args->put_Cancel(TRUE);
            });
        const auto completed = handler<ICoreWebView2NavigationCompletedEventHandler,
                                       ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs*>(
            [weak = weak_from_this()](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) {
                if (const auto state = weak.lock()) {
                    BOOL success{};
                    state->pageReady_ = SUCCEEDED(args->get_IsSuccess(&success)) && success;
                    if (!state->pageReady_) {
                        state->fail(L"Не удалось открыть встроенную страницу WebView2.");
                    }
                }
                return S_OK;
            });
        const auto process = handler<ICoreWebView2ProcessFailedEventHandler,
                                     ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs*>(
            [weak = weak_from_this()](ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs*) {
                if (const auto state = weak.lock()) {
                    state->fail(L"Процесс WebView2 завершился с ошибкой.");
                }
                return S_OK;
            });

        EventRegistrationToken registration{};
        return request && starting && completed && process &&
            SUCCEEDED(web_->AddWebResourceRequestedFilter(L"https://petcursor.local/*",
                                                         COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)) &&
            SUCCEEDED(web_->add_WebResourceRequested(request.Get(), &registration)) &&
            SUCCEEDED(web_->add_NavigationStarting(starting.Get(), &registration)) &&
            SUCCEEDED(web_->add_NavigationCompleted(completed.Get(), &registration)) &&
            SUCCEEDED(web_->add_ProcessFailed(process.Get(), &registration));
    }

    HRESULT serveResource(ICoreWebView2WebResourceRequestedEventArgs* args) {
        ComPtr<ICoreWebView2WebResourceRequest> request;
        LPWSTR uri{};
        if (FAILED(args->get_Request(&request)) || FAILED(request->get_Uri(&uri)) || !uri) {
            return E_FAIL;
        }
        WORD id = 0;
        if (std::wcscmp(uri, livePage) == 0) {
            id = ID_LIVE_HTML;
        } else if (std::wcscmp(uri, engineScript) == 0) {
            id = ID_LIVE_ENGINE;
        } else if (std::wcscmp(uri, liveScript) == 0) {
            id = ID_LIVE_SCRIPT;
        }
        CoTaskMemFree(uri);
        const auto bytes = id ? resourceBytes(instance_, id) : ResourceBytes{};
        ComPtr<IStream> content;
        content.Attach(bytes.data ? SHCreateMemStream(bytes.data, bytes.size) : nullptr);
        const auto headers = id == ID_LIVE_HTML ? L"Content-Type: text/html; charset=utf-8\r\n"
                                                : L"Content-Type: text/javascript; charset=utf-8\r\n";
        ComPtr<ICoreWebView2WebResourceResponse> response;
        const auto result = environment_->CreateWebResourceResponse(content.Get(), content ? 200 : 404,
                                                    content ? L"OK" : L"Not Found", headers, &response);
        return FAILED(result) ? result : args->put_Response(response.Get());
    }

    bool position(LiveFrame::Center center, int extent) {
        const auto left = std::floor(center.x - extent / 2.0 + 0.5);
        const auto top = std::floor(center.y - extent / 2.0 + 0.5);
        if (left < LONG_MIN || top < LONG_MIN) {
            return false;
        }
        POINT topLeft{static_cast<LONG>(left), static_cast<LONG>(top)};
        const bool resized = extent != extent_;
        if (!resized && topLeft.x == topLeft_.x && topLeft.y == topLeft_.y) {
            return true;
        }
        const UINT flags = SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER | (resized ? 0 : SWP_NOSIZE);
        if (!SetWindowPos(window_, nullptr, topLeft.x, topLeft.y, extent, extent, flags) ||
            (resized && FAILED(controller_->put_Bounds({0, 0, extent, extent})))) {
            return false;
        }
        extent_ = extent;
        topLeft_ = topLeft;
        return SUCCEEDED(controller_->NotifyParentWindowPositionChanged());
    }

    bool presentMarker(double opacity) {
        if (opacity == 0) {
            if (markerWindow_ && IsWindowVisible(markerWindow_)) {
                ShowWindow(markerWindow_, SW_HIDE);
            }
            return true;
        }
        if (!markerWindow_) {
            markerWindow_ = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST |
                                            WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                                            className, className, WS_POPUP, pointer_.x, pointer_.y, 1, 1,
                                            nullptr, nullptr, instance_, nullptr);
            if (!markerWindow_) {
                return false;
            }
        }
        const auto dpi = windowDpi(markerWindow_);
        const bool precise = cursorMode_ == CursorMode::precise;
        const bool redraw = dpi != markerDpi_ || opacity != drawnMarkerOpacity_ || precise != drawnPrecise_;
        const bool visible = IsWindowVisible(markerWindow_);
        if (!redraw && visible && pointer_.x == markerPoint_.x && pointer_.y == markerPoint_.y) {
            return true;
        }
        const auto scale = static_cast<double>(dpi) / USER_DEFAULT_SCREEN_DPI;
        const int extent = 2 * static_cast<int>(std::ceil(7.5 * scale)) + 1;
        if (redraw) {
            if (!markerSurface_.resize(extent)) {
                return false;
            }
            drawMarker(markerSurface_, extent, scale, opacity, precise);
        }
        POINT topLeft{pointer_.x - extent / 2, pointer_.y - extent / 2};
        POINT source{};
        SIZE dimensions{extent, extent};
        BLENDFUNCTION blend{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
        if (!UpdateLayeredWindow(markerWindow_, nullptr, &topLeft, &dimensions, markerSurface_.dc(), &source,
                                 0, &blend, ULW_ALPHA)) {
            return false;
        }
        if ((!visible || precise != drawnPrecise_) && !SetWindowPos(markerWindow_, precise ? HWND_TOPMOST : window_, 0, 0, 0, 0,
                                      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW)) {
            return false;
        }
        markerPoint_ = pointer_;
        markerDpi_ = dpi;
        drawnMarkerOpacity_ = opacity;
        drawnPrecise_ = precise;
        return true;
    }

    bool completeFrame(POINT point, const wchar_t* json) {
        const auto frame = readFrame(json);
        if (!frame || !position(frame->anchor.value_or(LiveFrame::Center::at(point)), extent_)) {
            return false;
        }
        anchor_ = frame->anchor;
        markerOpacity_ = frame->opacity;
        sound_ = frame->sound;
        frameRate_ = frame->frameRate;
        frameReady_ = true;
        everReady_ = true;
        if (!presentMarker(IsWindowVisible(window_) ? visibleMarkerOpacity() : 0)) return false;
        metrics_.record(submittedFrameAt_);
        return true;
    }

    bool submit(const std::wstring& script, POINT point, ULONGLONG now) {
        const auto callback = handler<ICoreWebView2ExecuteScriptCompletedHandler, HRESULT, LPCWSTR>(
            [weak = weak_from_this(), generation = generation_, point](HRESULT result, LPCWSTR json) {
                if (const auto state = weak.lock()) {
                    state->pending_ = false;
                    if (generation == state->generation_ && (FAILED(result) || !state->completeFrame(point, json))) {
                        state->fail(L"WebView2 вернул некорректный кадр.");
                    }
                }
                return S_OK;
            });
        submittedFrameAt_ = FrameMetrics::Clock::now();
        if (!callback || FAILED(web_->ExecuteScript(script.c_str(), callback.Get()))) {
            return false;
        }
        submittedAt_ = now;
        pending_ = true;
        return true;
    }

    HINSTANCE instance_;
    HWND window_{};
    HWND markerWindow_{};
    ComPtr<IDCompositionDevice> device_;
    ComPtr<IDCompositionTarget> target_;
    ComPtr<IDCompositionVisual> visual_;
    ComPtr<IDCompositionEffectGroup> opacityEffect_;
    ComPtr<ICoreWebView2Environment> environment_;
    ComPtr<ICoreWebView2CompositionController> composition_;
    ComPtr<ICoreWebView2Controller> controller_;
    ComPtr<ICoreWebView2> web_;
#ifdef __ICoreWebView2_19_INTERFACE_DEFINED__
    ComPtr<ICoreWebView2_19> memoryTarget_;
    bool lowMemory_ = false;
#endif
    std::optional<ULONGLONG> hiddenAt_;
    SpriteSurface markerSurface_;
    std::optional<LiveFrame::Center> anchor_;
    POINT topLeft_{};
    POINT pointer_{};
    POINT markerPoint_{};
    int extent_ = 0;
    UINT markerDpi_ = 0;
    double markerOpacity_ = 0;
    double drawnMarkerOpacity_ = 0;
    bool pageReady_ = false;
    bool frameReady_ = false;
    bool everReady_ = false;
    bool failed_ = false;
    bool pending_ = false;
    const wchar_t* failure_ = L"Не удалось запустить WebView2.";
    int frameRate_ = 24;
    int opacity_ = 100;
    CursorMode cursorMode_ = CursorMode::normal;
    bool drawnPrecise_ = false;
    unsigned generation_ = 0;
    SoundCue sound_ = SoundCue::none;
    ULONGLONG startedAt_;
    ULONGLONG submittedAt_ = 0;
    FrameMetrics metrics_;
    FrameMetrics::Clock::time_point submittedFrameAt_{};
};

LiveOverlay::LiveOverlay(HINSTANCE instance, bool enabled) : instance_(instance), enabled_(enabled) {}

LiveOverlay::~LiveOverlay() = default;

bool LiveOverlay::acceptsInput() const {
    return state_ && state_->acceptsInput();
}

int LiveOverlay::frameRate() const {
    return state_ ? state_->frameRate() : 24;
}

FrameMetrics LiveOverlay::metrics() const {
    return state_ ? state_->metrics() : FrameMetrics{};
}

const wchar_t* LiveOverlay::status() const {
    if (!enabled_) return L"PNG по параметру запуска";
    if (!state_ && failures_) return L"PNG, повторный запуск WebView2";
    if (!state_ || !state_->ready()) return L"PNG, запуск WebView2";
    return L"WebView2";
}

void LiveOverlay::retry() {
    state_.reset();
    retryAt_ = 0;
    failures_ = 0;
}

bool LiveOverlay::draw(POINT point, const wchar_t* coat, int buttons, bool busy, const Preferences& settings,
                       CursorMode cursor, bool reducedMotion, int edgeX, int edgeY, std::vector<LiveInput>& events) {
    if (!enabled_) {
        return false;
    }
    const auto now = GetTickCount64();
    const auto fallback = [this, now, &events] {
        logEvent(state_->failure());
        state_.reset();
        events.assign(1, {LiveEvent::reset});
        retryAt_ = now + std::min<ULONGLONG>(60000, 2000ULL << std::min(failures_, 5U));
        ++failures_;
    };
    if (!state_ && now >= retryAt_) {
        state_ = std::make_shared<State>(instance_);
        if (!state_->start()) {
            fallback();
        }
    }
    if (!state_) {
        return false;
    }
    const bool ready = state_->draw(point, coat, buttons, busy, settings, cursor, reducedMotion, edgeX, edgeY, events);
    if (state_->failed()) {
        fallback();
        return false;
    }
    if (ready && failures_) {
        logEvent(L"WebView2 восстановлен.");
        failures_ = 0;
    }
    return ready;
}

void LiveOverlay::hide() {
    if (state_) {
        state_->hide();
    }
}

void LiveOverlay::trimWhenHidden() {
    if (state_) state_->trimWhenHidden();
}

SoundCue LiveOverlay::takeSound() {
    return state_ ? state_->takeSound() : SoundCue::none;
}
