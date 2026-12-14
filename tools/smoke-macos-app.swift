// Local executable on a disposable hosted Mac, not a Gatekeeper or DMG test.
import AppKit
import CoreGraphics

enum SmokeError: Error {
    case wrongHost, earlyExit(Int32), noWindow, didNotQuit
}

func smoke() throws {
    let env = ProcessInfo.processInfo.environment
    guard env["RUNNER_ENVIRONMENT"] == "github-hosted", env["RUNNER_OS"] == "macOS",
          CommandLine.arguments.count == 2 else { throw SmokeError.wrongHost }

    let app = Process()
    app.executableURL = URL(fileURLWithPath: CommandLine.arguments[1])
    try app.run()
    defer { if app.isRunning { app.terminate() } }
    let pid = app.processIdentifier
    let deadline = ProcessInfo.processInfo.systemUptime + 60
    while ProcessInfo.processInfo.systemUptime < deadline {
        guard app.isRunning else { throw SmokeError.earlyExit(app.terminationStatus) }
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                 kCGNullWindowID) as? [[String: Any]] ?? []
        for window in windows {
            guard window[kCGWindowOwnerPID as String] as? Int32 == pid,
                  window[kCGWindowLayer as String] as? Int == 0,
                  let bounds = window[kCGWindowBounds as String] as? [String: NSNumber],
                  let width = bounds["Width"], let height = bounds["Height"],
                  width.intValue >= 780, height.intValue >= 560,
                  let running = NSRunningApplication(processIdentifier: pid),
                  running.isFinishedLaunching, app.isRunning else { continue }
            print("Visible application window pid=\(pid) size=\(width)x\(height)")
            guard running.terminate() else { throw SmokeError.didNotQuit }
            let stop = ProcessInfo.processInfo.systemUptime + 15
            while app.isRunning && ProcessInfo.processInfo.systemUptime < stop {
                Thread.sleep(forTimeInterval: 0.1)
            }
            guard !app.isRunning, app.terminationReason == .exit, app.terminationStatus == 0
            else { throw SmokeError.didNotQuit }
            print("Application exited normally")
            return
        }
        Thread.sleep(forTimeInterval: 0.2)
    }
    throw SmokeError.noWindow
}

do {
    try smoke()
} catch {
    print("macOS smoke failed: \(error)")
    exit(1)
}
