# datt-oh

A Windows desktop app for installing the **Datto RMM agent**. Choose a customer site in a polished UI, then download and run the Datto installer — or drive the whole thing from the command line in silent mode.

Built with **Tauri v2**, **React**, **TypeScript**, **Vite**, **Tailwind CSS v4**, **daisyUI v5**, and a **Rust** backend.

<!-- markdownlint-disable-next-line MD033 -->
<img width="1479" height="917" alt="image" src="https://github.com/user-attachments/assets/d8941809-3ec7-4c84-a8a9-37f1394da908" />

## Prerequisites

- [Node.js](https://nodejs.org/) (npm)
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- Tauri system prerequisites for Windows:
  - Microsoft C++ Build Tools (MSVC) or a MinGW-w64 GNU toolchain
  - [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (preinstalled on Windows 11)
- Release builds (`npm run tauri build`) request Administrator elevation at launch (UAC prompt), because the Datto installer requires it. Dev builds (`npm run tauri dev`) do not, so the UI runs from a normal terminal, but clicking Install Agent there fails with os error 740; to test a real install, run the terminal as Administrator or use a release build.

## Building

```sh
npm install          # install frontend dependencies
npm run tauri dev    # run in development (hot reload)
npm run tauri build  # produce a production Windows bundle
npm run typecheck    # TypeScript-only check (tsc --noEmit)
npm run sync         # sync version + app icons without building
npm run dev          # Vite dev server only (no Tauri window)
npm run build        # tsc + vite build (frontend only, into dist/)
npm run sites        # developer tool: generate sites.json from the Datto RMM API
```

`npm run tauri dev` and `npm run tauri build` first copy the version from `src-tauri/Cargo.toml` into `package.json`/`package-lock.json`, then automatically regenerate the app icons from `resources/logo.webp` / `resources/logo.ico` and clear the cached app build when either file changes (unchanged logos are skipped). `logo.webp` must be square.

## Configuration

Configuration is resolved from several sources, in this order of precedence:

1. CLI arguments
2. Environment variables
3. `.env`
4. JSON config defaults
5. Hardcoded safe defaults

### Environment variables

| Variable        | Purpose                                                                        |
| --------------- | ------------------------------------------------------------------------------ |
| `MODE`          | `ui` or `silent`                                                               |
| `SILENT`        | `1`/`true`/`yes`/`on` enables silent mode                                      |
| `CONFIG`        | Local path or web URL to the JSON config                                       |
| `INSTALLER_URL` | URL to download the Datto installer from                                       |
| `SAVE_PATH`     | Full local path where the installer should be saved                            |
| `SITE`          | Site ID from the config `sites` array                                          |
| `SITE_ID`       | Alias for `SITE`                                                               |
| `SITE_UID`      | Optional site UID override (replaces the config site's `siteUid`)              |
| `PLATFORM`      | Datto RMM platform subdomain (e.g. `concord`); overrides `installer.platform`  |
| `EXTRA_ARGS`    | Optional raw installer args (whitespace-separated)                             |
| `LOG_PATH`      | Optional custom log file path                                                  |

Copy `.env.example` to `.env` and adjust as needed. Only the first `.env` found (`../.env`, `.env`, then next to the exe) is read, and real environment variables win over it. `.env.example` also lists the sites-generator variables (`DATTO_API_KEY`, `DATTO_API_SECRET`, `SITES_OUT`; see [Generating the site list](#generating-the-site-list)).

### JSON config

The JSON config can be a local file or an HTTP(S) URL. See `config.json` for a complete example.

- **`app`**: header branding and window title (`title`, `subtitle`). A missing `subtitle` is simply not shown. The footer credit is hardcoded in the UI.
- **Version badge**: the `v<version>` badge in the header isn't configurable. It is read from the built app, so it always matches the binary. The single source of truth is `version` in `src-tauri/Cargo.toml`. `tauri.conf.json` deliberately has no `version`, and `package.json` is overwritten from Cargo on every dev/build, so never edit its version by hand.
- **`sites`**: customer sites. The selected site's `siteUid` (the UID Datto RMM assigns to it) is substituted into the agent download URL, which is what ties the installed agent to that site.

**Download URL.** It comes from `installer.downloadUrlTemplate` (default `https://{{platform}}.rmm.datto.com/download-agent/windows/{{siteUid}}`). `{{platform}}` is taken from `installer.platform`, `PLATFORM`, or `/platform`. `/installerUrl` bypasses the template entirely. Check the template against the agent download link in your own Datto RMM site settings, because the format can differ by platform or region.

**Installer arguments.** The Datto agent installer needs no site argument, so the app passes none. The only way to supply installer switches is the raw `/extraArgs` CLI/env value.

**Success codes.** `installer.successExitCodes` (default `[0, 3010]`) lists the exit codes treated as success.

## Usage

datt-oh runs in one of two modes: **UI mode** (the default) for installing by hand, and **silent mode** for scripts and unattended installs.

### UI mode

```sh
datt-oh.exe
datt-oh.exe /config=https://example.com/datto-config.json
```

#### **Installing an agent**

1. Pick a customer site from the dropdown. Type to filter the list. **Install Agent** stays disabled until you choose a real site (the `----------` placeholder doesn't count). Set `defaults.siteId` in the config to pre-select one.
2. Click **Install Agent** and confirm. Nothing is downloaded until you say yes.
3. After the download, the app checks the file: its SHA-256 hash, the optional `installer.sha256` checksum, and the Authenticode signature. A second dialog shows the results, with warnings if the installer is unsigned or the checksum was skipped.
4. Confirm again and the installer runs. If the hash contradicts a configured `installer.sha256`, the install is aborted.

Answering No at either step cancels cleanly. A file that was already downloaded stays on disk.

#### **If an installer is already on disk**

On startup, and again when you press **Install Agent**, the app looks for an installer at the save path (the `/savepath` override, otherwise `installer.defaultSavePath`). If it finds one, it verifies it and shows the path, size, SHA-256 and signature, then asks whether to run it.

- Answer No and it asks whether to delete the file. **Keep it** leaves the file alone.
- A file whose hash contradicts `installer.sha256` is never offered for install, only for deletion.

#### **Cleaning up**

- After the installer runs, whether it succeeds or fails, a dialog offers to delete the installer file.
- The red paint-brush button at the left of the footer (tooltip "Cleanup Old Install Files") does the same on demand, after a confirmation. If there is nothing to delete, you get a notice with an **Acknowledge [15s]** button that closes itself after 15 seconds, or sooner if you click it.
- Closing the window (close button, Alt+F4, taskbar) while an installer is still on disk asks whether to delete it first. This is skipped while a download, verification or install is running.

#### **The window**

- The title comes from `app.title` in the config.
- It grows if its content outgrows it, but never shrinks on its own.
- It has no frame. Drag any background area to move it, and use the green, yellow and red buttons at the top right to maximize, minimize or close.
- `F11` toggles maximize, and `Esc` restores the window while it is maximized.
- The left side holds the site dropdown and status. The right side is a live log panel.

#### **Effects and extras**

- A neon cursor and a trailing reticle that frames whatever you hover replace the plain pointer.
- Two buttons in the header control the effects. Each cycles through three states when clicked, and your choice is remembered between launches. Hover a button to see its current state.
  - **Cursor effects** (cursor arrow icon): *Full* (the themed cursor plus the reticle), *Cursor Only* (muted purple button; the themed cursor without the reticle), or *Off* (the normal Windows cursor).
  - **Fireworks show** (burst icon): *Full* (everything), *Lite* (the default; no bottom fountains or side tubes, and fewer fireworks), or *Text + Smiley Only* (just the banner and the final smiley).
- The fireworks show plays when an install finishes successfully. Press `Esc` to cancel it. It is skipped if Windows is set to reduce motion.
- Three badges at the bottom right of the footer show CPU (green), RAM (cyan) and GPU (magenta) usage as `this app | whole machine`. The app's figure includes its WebView2 subprocesses. Hover a badge for its label.
- The author credit at the bottom left of the footer opens the project's GitHub page in your default browser.

### Silent mode

```sh
datt-oh.exe /silent /site=77FORT /config=./config.json
datt-oh.exe -silent -site 77FORT -config C:\Path\config.json
datt-oh.exe /mode=silent /site=77FORT
```

Silent mode never shows a window and never asks a question. It:

1. resolves the site,
2. downloads the installer,
3. verifies it (exit code `9` if a configured `installer.sha256` doesn't match),
4. runs it,
5. writes a log, and
6. exits with a code that tells you what happened (see [Silent-mode exit codes](#silent-mode-exit-codes)).

### CLI arguments

Both `/arg` and `-arg` styles work, with either `=value` or a space before the value. Quote paths that contain spaces.

| Argument | What it does |
| --- | --- |
| `/silent` or `-silent` | Run in silent mode |
| `/mode=ui` or `-mode=silent` | Pick the mode explicitly |
| `/config=<path-or-url>` | Local path or URL of the JSON config |
| `/site=<id>` or `-siteId <id>` | Site ID from the config's `sites` list |
| `/siteUid=<uid>` | Override the site's UID |
| `/platform=<name>` | Datto RMM platform, e.g. `concord` |
| `/installerUrl=<url>` | Download from this exact URL, skipping the template |
| `/savePath=<path>` | Where to save the installer |
| `/extraArgs="<args>"` | Raw switches to pass to the installer |
| `/logPath=<path>` | Where to write the log file |

Examples:

```powershell
/config=https://example.com/datto-config.json
-config "C:\Path\config.json"
/installerUrl=https://concord.rmm.datto.com/download-agent/windows/<siteUid>
/savePath="C:\ProgramData\datt-oh\DattoAgent\AgentSetup.exe"
/siteUid=00000000-0000-0000-0000-000000000001
/logPath="C:\ProgramData\datt-oh\logs\installer.log"
```

## Generating the site list

`npm run sites` (alias `npm run configurator`) pulls every site from the Datto RMM API and writes `sites.json` in the repo root, then prints the file's full path. It is a developer tool, not part of the app. The output is gitignored because it holds real customer data. Copy its `sites` array into `config.json`.

Requires Node 22.18 or newer, which runs the TypeScript script directly.

### Credentials and options

Anything not set in the environment or `.env` is asked for in the terminal:

- `DATTO_API_KEY` and `DATTO_API_SECRET` (the secret is typed hidden). Create the keys in Datto RMM under Setup > Users > your user > API Access.
- The platform, set by `--platform` or `PLATFORM`. If neither is set, you are asked, defaulting to `installer.platform` from `config.json` (press Enter to accept). A short name like `vidal` uses `https://vidal-api.centrastage.net`; a full `http(s)://` URL is used as given.

With no terminal (for example when piped), a missing value is an error instead of a prompt. `--out <file>` (or `SITES_OUT`) changes the output path.

### How names are handled

Datto sites only have a name, so the script splits it into a short name and a display name at the first spaced dash (` - `, ` – `, ` — `), colon, or semicolon. For example, `77FORT - Fortress Security` and `77FORT: Fortress Security` both become `77FORT` and `Fortress Security`. An unspaced hyphen like `Coca-Cola` is not a delimiter, and a name with no delimiter is used as both.

- Ids come from the short name, with a `-2` suffix added on collision.
- Sites are sorted by short name.
- The built-in "Deleted Devices" site is skipped.
- A site with no name is called `Site <first 8 chars of its UID>`.

Review the result before using it.

### Fixing names Datto gets wrong

Put corrections in `scripts/site-names.json` (gitignored, since it lists customers). Each key is a Datto site name or code. The value is either the display name, or `{ "shortName": ..., "displayName": ... }` to change the short name too.

A code key only applies to a site whose Datto name has no delimiter; use the full Datto name as the key for sites that share a code. The run reports how many fixes applied and lists any that matched no site.

## Output

- **UI mode** logs progress to an on-screen log panel.
- **Silent mode** writes to the log file and exits with a code.

Default log path: `C:\ProgramData\datt-oh\logs\installer.log`

### Silent-mode exit codes

|  Code  | Meaning                                                                                            |
| -----: | -------------------------------------------------------------------------------------------------- |
|   `0`  | Success                                                                                            |
|   `2`  | Config path missing, or config load failed                                                         |
|   `3`  | Config invalid                                                                                     |
|   `5`  | File-system error                                                                                  |
|   `6`  | Missing required input (site, platform, or save path)                                              |
|   `7`  | Invalid site, or empty site UID                                                                    |
|   `8`  | Download/network failure                                                                           |
|   `9`  | Installer could not launch, SHA-256 mismatch, or the installer exited non-zero with no usable code |
|   `1`  | Unexpected/unknown error                                                                           |
|  other | The installer's own positive exit code, when it is not a success code                              |

## Architecture

```mermaid
flowchart LR
    A[CLI / env / .env] --> B[Startup resolution]
    B --> C{Mode}
    C -->|ui| D[React UI]
    C -->|silent| E[Silent install flow]
    D --> F[Tauri commands]
    E --> F
    F --> G[Config loader]
    F --> H[Install planner]
    F --> I[Downloader]
    F --> J[Process runner]
    G --> K[Local file or HTTP URL]
    I --> L[Save installer]
    J --> M[Run AgentSetup.exe with args]
```

The **Rust backend is authoritative** for config loading, filesystem access, downloading, installer verification, installer execution, and logging. The frontend never runs the installer directly.

## Modules

### Frontend (`src/`)

- `App.tsx`, `main.tsx` — entry point and provider wiring (`vite-env.d.ts` only pulls in Vite's client types)
- `components/` — `AppShell`, `Header`, `SiteSelect`, `InstallerStatus`, `InstallButton`, `LogPanel`, `ErrorPanel`, `CopyButton`, `CleanupButton`, `ConfirmDialog`, `CursorFx`, `FireworksShow`, `EffectsToggle`, `FireworksToggle`, `TooltipLayer`, `ResourceBadges`
- `lib/` — `types`, `tauri` (command wrappers), `format` (byte/percent formatting), `badgeColor`, `validation`, `errors`
- `state/installerStore` — React context + state machine
- `index.html` — entry page with an inline dark first-paint style and spinner (no white flash on launch)
- `styles.css` — warpburple theme (Tailwind v4 + daisyUI v5); fonts: M PLUS 2 (sans) and M PLUS 1 Code (mono) via Fontsource, bundled offline

### Backend (`src-tauri/src/`)

- `main.rs` — binary entry point
- `lib.rs` — silent-mode flow + Tauri builder
- `commands/` — `config`, `installer`, `input`, `resources`
- `services/` — `arg_parser`, `config_loader`, `downloader`, `verifier`, `install_planner`, `process_runner`, `logging`, `resource_monitor` (CPU/RAM/GPU sampling via `sysinfo` and the Windows performance counters)
- `models/` — `config`, `installer`, `errors`, `startup`
