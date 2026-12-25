import AppKit
import Darwin

// Run with the live desktop pet active. No clicks or screenshots.
guard let pid = NSRunningApplication.runningApplications(withBundleIdentifier: "local.petcursor.desktop").first?.processIdentifier,
      let start = CGEvent(source: nil)?.location, NSEvent.pressedMouseButtons == 0 else {
    print("Start PetCursor and release the mouse buttons")
    exit(2)
}
let screen = CGDisplayBounds(CGMainDisplayID())
func move(_ dx: CGFloat, _ dy: CGFloat = 0) {
    guard NSEvent.pressedMouseButtons == 0 else { exit(2) }
    let point = CGPoint(x: screen.midX + dx, y: screen.midY + dy)
    guard CGWarpMouseCursorPosition(point) == .success else { exit(2) }
}
let settings = UserDefaults(suiteName: "local.petcursor.desktop")
let oldSize: Double = [0: 48.0, 1: 64.0, 2: 96.0][settings?.integer(forKey: "sizeIndex") ?? 1] ?? 64
let size: Double = (settings?.object(forKey: "petSize") as? Double) ?? oldSize
func petCenter() -> CGPoint? {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0) as? [[String: Any]] ?? []
    for window in windows where window["kCGWindowOwnerPID"] as? Int32 == pid {
        guard let bounds = window["kCGWindowBounds"] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: bounds),
              rect.width >= 54, rect.width == rect.height else { continue }
        return CGPoint(x: rect.midX, y: rect.midY)
    }
    return nil
}
move(-80)
usleep(1_200_000)
func reach(_ center: CGPoint, _ x: CGFloat, _ y: CGFloat) -> CGFloat {
    let dx = center.x - screen.midX - x
    let dy = center.y - screen.midY - y - CGFloat(size) * 0.3
    return hypot(dx, dy / 0.6)
}
guard let initial = petCenter() else { CGWarpMouseCursorPosition(start); exit(1) }
let baseline = reach(initial,-80,0)
for stroke in 0..<6 {
    for step in 1...6 {
        let x = CGFloat(step) * 26 - 78
        move(stroke.isMultiple(of: 2) ? x : -x)
        usleep(14_000)
    }
}
usleep(2_000_000)
var samples: [CGPoint] = []
for i in 0..<30 {
    move(-78 + CGFloat(i) * 12, CGFloat(i) * 3)
    usleep(16_000)
    if let center = petCenter() { samples.append(center) }
}
usleep(1_600_000)
let final = petCenter()
CGWarpMouseCursorPosition(start)
guard samples.count == 30, let first = samples.first, let last = final else {
    print("Missing PetCursor window")
    exit(1)
}
let drift = samples.map { hypot($0.x - first.x, $0.y - first.y) }.max()!
// A settled body lies on the same projected reach ellipse at every bearing.
let lag = abs(reach(last,270,87) - baseline)
print("Window drift during fall:", drift, "pt, final reach error:", lag, "pt")
exit(drift == 0 && lag < 2 ? 0 : 1)
