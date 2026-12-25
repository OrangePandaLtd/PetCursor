import AppKit
import Darwin

// Run with PetCursor active and the system arrow hidden. No button events.
guard let symbol = dlsym(dlopen(nil, RTLD_LAZY), "CGCursorIsVisible"),
      let start = CGEvent(source: nil)?.location, NSEvent.pressedMouseButtons == 0 else {
    print("Cannot sample pointer state, or a mouse button is held")
    exit(2)
}
let visible = unsafeBitCast(symbol, to: (@convention(c) () -> boolean_t).self)
let screen = CGDisplayBounds(CGMainDisplayID())
var failures: [String] = []
func move(_ x: CGFloat, _ y: CGFloat, _ stage: String, delay: UInt32) {
    guard NSEvent.pressedMouseButtons == 0 else {
        print("Stopped on user input")
        exit(2)
    }
    guard CGWarpMouseCursorPosition(CGPoint(x: x, y: y)) == .success else {
        failures.append("warp failed")
        return
    }
    var count = 0
    for _ in 0..<(delay / 5_000) {
        usleep(5_000)
        if visible() != 0 { count += 1 }
    }
    if count > 0 { failures.append("\(stage) × \(count)") }
}
move(screen.midX, screen.midY, "baseline", delay: 200_000)
for i in 0..<14 {
    move(screen.midX + (i.isMultiple(of: 2) ? -150 : 150), screen.midY, "shake", delay: 25_000)
}
move(screen.midX, screen.midY, "after shake", delay: 150_000)
move(screen.midX, 4, "menu bar", delay: 120_000)
move(screen.midX, 0, "top edge", delay: 120_000)
move(screen.midX, screen.midY, "after menu bar", delay: 150_000)
move(start.x, start.y, "restored", delay: 150_000)
print("Visible cursor samples:", failures)
exit(failures.isEmpty ? 0 : 1)
