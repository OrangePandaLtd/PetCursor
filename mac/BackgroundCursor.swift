import AppKit
import Darwin

// CGDisplayHideCursor may return success in a background process without
// hiding anything. Opt in on this process's WindowServer connection only.
// The symbols are private, so resolve them at runtime and fail closed.
enum BackgroundCursor {
    // Core Graphics has no replacement for this deprecated visibility check.
    static let isVisible: () -> Bool = {
        typealias Visibility = @convention(c) () -> boolean_t
        guard let handle = dlopen(nil, RTLD_LAZY) else { return { false } }
        defer { dlclose(handle) }
        guard let symbol = dlsym(handle, "CGCursorIsVisible") else { return { false } }
        let visible = unsafeBitCast(symbol, to: Visibility.self)
        return { visible() != 0 }
    }()

    static func enable() -> Bool {
        typealias Connection = @convention(c) () -> Int32
        typealias SetProperty = @convention(c) (Int32, Int32, CFString, CFBoolean) -> Int32
        guard let handle = dlopen(nil, RTLD_LAZY) else { return false }
        defer { dlclose(handle) }
        guard let get = dlsym(handle, "CGSMainConnectionID"),
              let set = dlsym(handle, "CGSSetConnectionProperty") else { return false }
        let id = unsafeBitCast(get, to: Connection.self)()
        guard id != 0 else { return false }
        let property = unsafeBitCast(set, to: SetProperty.self)
        return property(id, id, "SetsCursorInBackground" as CFString, kCFBooleanTrue) == 0
    }
}
