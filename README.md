# NEXUS PC

A controller-first game launcher for Windows, in the style of a games console.
It finds the games you already have installed in **Steam, Epic Games and GOG** and puts them in one place you can drive from the couch with a controller. No accounts or sign-in needed.

## Download

Go to the **Releases** page and download `NEXUS-PC-Setup-x.y.z.exe`, then run it.

Windows may show a "Windows protected your PC" (SmartScreen) message because the app isn't code-signed yet. Choose **More info**, then **Run anyway**.

## Controls

| Control | What it does |
| --- | --- |
| D-pad / left stick | Move around |
| A | Play the selected game |
| B | Jump back to your games |
| LB / RB | Switch between launchers |
| Xbox button (in a game) | Pause the game and return to NEXUS |
| Xbox button (in NEXUS) | Resume the paused game |
| F11 | Windowed mode (shows the mouse) |

While a game is paused you can browse and start a different game. NEXUS closes the paused game first so it stops using resources.

## Tips

- **Steam's overlay opens on the Xbox button?** In Steam, open Settings > Controller and turn off "Enable Steam Input for Xbox controllers" (or disable Steam Input for that game).
- **Windows Game Bar opens on the Xbox button?** Turn off "Open Xbox Game Bar using this button on a controller" in Windows Settings > Gaming.
- Pausing freezes the game's processes. Online games can disconnect when frozen; set `PAUSE_GAME = false` near the top of `main.js` to bring the launcher forward without freezing.

## Not done yet

- Pause/resume tracking for GOG relies on the game's own process; EA and Ubisoft games aren't detected yet.
- Artwork for Epic and GOG games (Steam games use Steam's artwork).
- Controller-as-mouse for the Windows desktop.
- PlayStation controllers work only if Windows sees them as Xbox controllers (e.g. through Steam Input or DS4Windows).

## Run from source

1. Install Node.js (LTS).
2. In the project folder run `npm install`
3. Then run `npm start`

To build the installer yourself, run `npm run dist` (output goes in `dist/`).

## Publishing a release

Push a tag such as `v0.1.0` (or create a release on GitHub with that tag). The included GitHub Actions workflow builds the installer and attaches it to the release.
