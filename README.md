# What is this?

I started to learn piano over 40 years ago, but stopped after only a couple of years. 42 years later, I own a Yamaha Digital Piano P-125. I want to learn again, but I am unwilling to pay a month subscription. So I'm writing a program to learn.

## Running

The recorder (milestone 1) is a web app in `web/`. It needs a browser with Web MIDI, so use **Chrome** (Safari doesn't support it).

```
cd web
npm install
npm run dev
```

Open http://localhost:5173 in Chrome, click **Connect to piano**, and allow MIDI access. Plug the P-125's **USB TO HOST** port into the Mac.

- `npm test`: unit tests
- `npm run check`: type check
- `tools/midi-probe`: command-line check of what the piano sends

### iPad app

The iPad app (`ios/`) is a thin Swift shell around the same web app. It reads the piano through CoreMIDI, gives the page the standard Web MIDI API, and saves takes as JSON files you can see in the Files app (On My iPad › Piano Coach).

```
cd ios
cp Config/Local.xcconfig.example Config/Local.xcconfig   # set DEVELOPMENT_TEAM
xcodegen generate
open PianoCoach.xcodeproj
```

Pick your iPad as the destination and Run. The build step compiles `web/` and bundles it into the app. On the iPad, turn on Settings › Privacy & Security › Developer Mode, then connect the P-125's **USB TO HOST** port to the iPad's USB-C port.

For quick iteration, set `DEV_SERVER_URL` in `Local.xcconfig` to the Vite dev server on your Mac. The app then loads live code with hot reload, and you can inspect it with Safari's Develop menu.

See `docs/DESIGN.md` for the plan and `docs/p125-midi.md` for what the piano sends.

## License

MIT. See `LICENSE`.
