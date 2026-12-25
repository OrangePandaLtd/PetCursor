import AppKit
import Darwin

// A separate foreground application must own the pointer for this regression test.
let app = NSApplication.shared
let original = NSWorkspace.shared.frontmostApplication
let window = NSWindow(contentRect:NSRect(x:0,y:0,width:60,height:60),
                      styleMask:[.titled],backing:.buffered,defer:false)
window.center()
app.setActivationPolicy(.regular)
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps:true)
let process = Process()
process.executableURL = URL(fileURLWithPath:CommandLine.arguments[1])
// Use the process-only argument domain. Leave the user's saved mode untouched.
process.arguments = ["-cursorMode","dynamic","-soundEnabled","NO","-pauseFullscreen","NO","-pauseGames","NO","-pauseVideo","NO","-pauseSharing","NO","-typingEnabled","NO","-hotkeyEnabled","NO"]
let visible = unsafeBitCast(dlsym(dlopen(nil,RTLD_LAZY),"CGCursorIsVisible")!,
                            to:(@convention(c)()->boolean_t).self)
var success = true
func check(_ expected:Bool, _ stage:String) {
    let state = visible() != 0
    print(stage, "visible:",state,"test window active:",app.isActive)
    success = success && state == expected && app.isActive
}
DispatchQueue.main.asyncAfter(deadline:.now()+0.5) {
    check(true,"before")
    do { try process.run() } catch { print(error); exit(1) }
}
DispatchQueue.main.asyncAfter(deadline:.now()+1.6) {
    check(false,"overlay running")
    if process.isRunning { process.terminate() } else { success = false }
}
DispatchQueue.main.asyncAfter(deadline:.now()+2.2) {
    check(true,"after exit")
    original?.activate(options:[])
    exit(success && !process.isRunning ? 0 : 1)
}
app.run()
