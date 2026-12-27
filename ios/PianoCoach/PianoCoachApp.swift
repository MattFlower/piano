import AVFoundation
import SwiftUI

@main
struct PianoCoachApp: App {
    init() {
        // The count-in click is the app's only sound. Use the playback category so the
        // iPad's Silent mode doesn't mute it, mixed with any music already playing.
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, options: [.mixWithOthers])
        try? session.setActive(true)
    }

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
