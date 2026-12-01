# NEXUS PC

A couch-friendly, controller-first game launcher for Windows. Sit back, pick up your controller and play. It works like a games console: it opens full screen, hides the mouse pointer, and is driven entirely by the controller.

NEXUS finds the games you already have installed in **Steam**, **Epic Games** and **GOG**. There is **no sign-in and no account**. It just reads your installed games from your PC.

> Not affiliated with or endorsed by Valve, Epic Games, GOG, Microsoft or Sony. Steam, Epic, GOG, Xbox and PlayStation are trademarks of their owners. The Xbox and PlayStation themes only copy the colours and general look, not any logos.

---

## Download and install

1. Go to the **Releases** page of this repository (right-hand side of the main page).
2. Download the latest **`NEXUS-PC-Setup-x.x.x.exe`**.
3. Run it. NEXUS installs for your user account only (no admin rights needed) and starts straight away.

**Windows SmartScreen warning:** because the installer isn't code-signed, Windows may say *"Windows protected your PC"*. Click **More info → Run anyway**. This is normal for small open-source apps.

**Requirements:** Windows 10 or 11, and at least one of Steam, Epic Games Launcher or GOG Galaxy with games installed. An Xbox-style controller is recommended (a keyboard works too).

---

## What it does

### Finds your games automatically
- **Steam**: all installed games, with full artwork (poster, banner and hero image).
- **Epic Games**: installed games.
- **GOG**: installed games.

- **Ubisoft Connect** and **EA app / Origin**: installed games, found from the registry. *(Best effort: these two haven't been tested against every setup. If one is missing, use the options below.)*
- **Any other game on your PC**: see *Add games yourself* below.

Press **Rescan** (in Settings, or the Rescan tile) any time after installing something new.

### Add games yourself
Open **Settings** and use:
- **Add a game...** pick a game's `.exe`, or a shortcut (`.lnk`) to it. This works for anything: emulators, mods, standalone or itch.io games, Minecraft launchers and so on.
- **Add a games folder...** pick a folder that contains one folder per game (for example `D:\Games`). NEXUS finds each game's main program automatically and adds them all. Press Rescan later to pick up new ones.
- **Hide game** (on any game's page) removes junk or duplicates from your library. **Settings → Show hidden games** brings them back.

For games that aren't from Steam, NEXUS looks for a Steam game with exactly the same name and borrows its artwork and description. If it can't find one, you get a coloured tile, and **Change image** lets you set your own. (The file pickers are normal Windows windows, so use the mouse or keyboard for them.)

### Console-style launcher
- Opens **full screen** and automatically **fits any screen size or resolution**.
- **No mouse pointer, no scroll bars.** The mouse is ignored, so you can't accidentally click around from the sofa.
- Your **Continue playing** row shows what you played most recently.
- Filter by launcher with the Steam / Epic / GOG tiles (or **LB / RB** on the controller).

### Game pages
Press **A** on a game to open its page instead of launching it straight away:
- Big hero banner and poster artwork
- Description, genres, developer and release year (**Steam games only**, needs an internet connection the first time, then it is remembered)
- **Play** (or **Resume** if that game is currently paused)
- **Change image** and **Reset image** (see below)

### Change any game's image
Some games (often Epic or GOG ones) have no artwork and show a plain coloured tile. Open the game's page and choose **Change image** to pick your own picture (PNG or JPG). It's used for the tile, the banner and the game page. **Reset image** puts the original back.

> The picker is a normal Windows file window, so use the mouse or keyboard for this one. The controller is paused while it is open.

### Pause with the Xbox button, like a console
While a game launched from NEXUS is running, press the **Xbox button**:
1. The game is **paused** (frozen) and NEXUS comes to the front.
2. NEXUS stays fully usable while the game is paused. A **pause bar** at the top has **Resume** and **Quit game**.
3. Press the **Xbox button again** (or choose **Resume**) to go back to the game exactly where you left it.
4. If you pick a **different game** while one is paused, NEXUS asks first, then **closes the paused game** so it isn't using up your CPU and memory.

NEXUS keeps itself **just behind the game window** (never minimised), so it is instantly ready to come back.

### Themes
Open **Themes** from the launchers row or from Settings. Use the arrows to preview, **A** to keep, **B** to cancel. Your choice is remembered.

NEXUS (default) · PlayStation style · Xbox style · Synthwave · Ember · Aurora · OLED Black

### Settings (top right)
Press **Up** from the launcher row to reach **Settings**, then **A**.

| Option | What it does |
| --- | --- |
| Themes | Opens the theme picker |
| Rescan games | Looks for newly installed games |
| Add a game... / Add a games folder... | Add anything the automatic scan doesn't find |
| Show hidden games | Appears when you have hidden something |
| Pause game with the Xbox button | On: the game is frozen while you're in NEXUS. Off: NEXUS just comes forward and the game keeps running (better for online games that might disconnect) |
| 24-hour clock | Switch the clock format |
| Start NEXUS with Windows | Launch NEXUS when you log in (installed version only) |
| Sleep PC / Restart PC / Shut down PC | Power options, each with a confirmation |
| Exit NEXUS | Closes NEXUS (asks first). A paused game carries on running |

---

## Controls

| Controller | Action |
| --- | --- |
| D-pad / left stick | Move around |
| **A** | Select / open game page / Play |
| **B** | Back / cancel / close menu |
| **LB / RB** | Previous / next launcher filter |
| **Xbox button** (in a game) | Pause the game and bring NEXUS forward |
| **Xbox button** (paused) | Resume the game |

Keyboard: arrow keys to move, Enter to select. **F11** switches between full screen and a normal window (the mouse works again in window mode).

**PlayStation controllers:** NEXUS reads the controller through Windows' Xbox-style (XInput) system. A PlayStation controller works if Windows sees it as an Xbox controller, for example through Steam Input or DS4Windows. The PlayStation button then acts as the Xbox button.

---

## Important setup tips (read this if the Xbox button misbehaves)

Other software also likes to grab the Xbox / Guide button. If pressing it opens something other than NEXUS, change these:

1. **Steam overlay** *(the most common culprit)*: in Steam, go to **Settings → In Game** and untick **Enable the Steam Overlay while in-game**. Otherwise Steam opens its own overlay ("Back to Game, Shift+Tab") instead of letting NEXUS take over.
2. **Steam Input**: in Steam, go to **Settings → Controller** and turn **off** *Enable Steam Input for Xbox controllers*. If a single game still misbehaves, right-click it → **Properties → Controller** → **Disable Steam Input**.
3. **Xbox Game Bar**: in Windows, go to **Settings → Gaming → Xbox Game Bar** and turn it **off** (or turn off "Open Xbox Game Bar using this button on a controller").

---

## Known limitations

- **Windows only.**
- **Descriptions and artwork come from Steam.** Other games get them only when a Steam game has the exact same name; otherwise set your own image.
- **Microsoft Store / Xbox app (Game Pass) games** and **Battle.net** aren't detected automatically yet. Add them with *Add a game*.
- **Epic games** need the Epic Games Launcher installed (NEXUS starts them through it). **GOG** games start directly from their install folder.
- **Pausing freezes the game's processes.** Most single-player games handle this perfectly. Online or anti-cheat games may disconnect or object. Turn off *Pause game with the Xbox button* in Settings for those.
- **Launching can involve a short delay** while Steam or Epic start up. NEXUS shows a "Launching…" screen until the game window appears.
- When you quit a game from NEXUS, a console window may flash very briefly. It's harmless.
- Not yet done: playtime tracking, a controller-friendly on-screen keyboard, and non-game apps (Netflix, YouTube and so on).

---

## Where your data is stored

NEXUS keeps its small settings files (theme, custom images, cached game descriptions and last-played times) in its own folder under your Windows user profile (`%APPDATA%`). Nothing is uploaded anywhere. The only network use is fetching public Steam artwork and game descriptions from Steam's servers.

To reset everything, close NEXUS and delete that folder.

---

## Run it from source (developers)

You need [Node.js](https://nodejs.org) (version 20 or newer).

```bash
npm install
npm start
```

Build the Windows installer yourself:

```bash
npm run dist
```

The installer appears in the `dist` folder.

### Project layout

| File | Purpose |
| --- | --- |
| `main.js` | Electron main process: window handling, pause/resume, launching, settings |
| `scanner.js` | Finds installed games (Steam, Epic, GOG, Ubisoft, EA, your folders) from local files |
| `preload.js` | Safe bridge between the app window and the main process |
| `src/` | The launcher interface (`index.html`, `style.css`, `app.js`) |
| `build/icon.png` | App icon |
| `.github/workflows/build.yml` | Builds the installer on GitHub |

---

## Publishing a new release (GitHub builds the installer for you)

1. Change `"version"` in `package.json` (for example `0.1.2`) and commit.
2. On GitHub go to **Releases → Create a new release**.
3. Type a new tag such as `v0.1.2` (it must start with `v`) and click **Publish release**.
4. Open the **Actions** tab. After a few minutes the finished `NEXUS-PC-Setup-0.1.2.exe` appears on that release, ready to download.

---

## Licence

MIT. Free to use, change and share.
