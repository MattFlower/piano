import SwiftUI

@main
struct PianoCoachApp: App {
    var body: some Scene {
        WindowGroup {
            WebAppView()
                .ignoresSafeArea() // the page pads itself with env(safe-area-inset-*)
                .onAppear {
                    // The app listens while you play, often without touching the screen,
                    // so don't let the iPad go to sleep while it's open.
                    UIApplication.shared.isIdleTimerDisabled = true
                }
        }
    }
}
