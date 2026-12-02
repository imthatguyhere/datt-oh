# FUNCTIONALITY.md

Implementation notes for datt-oh. Describes data flow, configuration, build/release packaging, and the behavior of each source module.

## Data Flow

```mermaid
sequenceDiagram
    participant CLI as CLI / env / .env
    participant Boot as lib.rs run()
    participant UI as React UI
    participant Cmd as Tauri commands
    participant Svc as Rust services

    Boot->>Boot: load .env, resolve startup args, detect mode
    alt silent mode
        Boot->>Svc: config_loader (local/remote)
        Boot->>Svc: install_planner (resolve site → download URL from siteUid)
        Boot->>Svc: downloader
        Boot->>Svc: verifier (aborts on configured-hash mismatch)
        Boot->>Svc: process_runner
        Boot->>Boot: exit(code)
    else ui mode
        Boot->>Cmd: register commands, launch window
        UI->>Cmd: get_startup_context
        UI->>Cmd: load_config
        opt installer already at save path
            UI->>Cmd: installer_exists
            UI->>Cmd: verify_installer
            UI->>UI: confirm run (yes/no), then confirm delete (yes/keep)
            UI->>Cmd: run_installer or delete_installer
        end
        UI->>Cmd: build_install_plan
        UI->>UI: confirm dialog (yes/no)
        UI->>Cmd: download_installer
        UI->>Cmd: verify_installer
        UI->>UI: confirm dialog (yes/no, shows hash + signature)
        UI->>Cmd: run_installer
    end
```

The Rust backend is authoritative. The frontend never touches the filesystem, downloads, or process execution directly.

## Configuration

Precedence (highest first): CLI args → environment variables → `.env` → JSON config defaults → hardcoded safe defaults.

- **CLI parsing** (`services/arg_parser.rs`) accepts `/key=value`, `-key=value`, `/key value`, `-key value`, `/flag`, and quoted values. Keys are case-insensitive. Aliases: `siteId`/`site_id` for `site`, and snake_case forms (`installer_url`, `save_path`, `site_uid`, `extra_args`, `log_path`) for the camelCase CLI keys. `silent` is always a bare flag (never consumes the next token). A space-separated value may not start with `/` or `-`; use `key=value` for those. Silent mode is active when `/silent` (or `SILENT=1/true/yes/on`) is given **or** `mode` resolves to `silent`; the two are tracked separately (`StartupArgs.silent` and `StartupArgs.mode`), and `StartupContext.silentUsed` reports only the flag. An unrecognised `mode` value is ignored.
- **`.env` loading** (`services/logging.rs::load_dotenv`) tries `../.env`, `.env`, then `<exe-dir>/.env` and loads only the first that exists (dotenvy does not override variables already set in the process environment).
- **JSON config** (`services/config_loader.rs`) loads a local path or HTTP(S) URL, parses with serde, and validates (non-empty `sites`, unique case-insensitive `id`, non-empty `siteUid` limited to letters/digits/`-`). Remote configs are fetched with a plain `reqwest` GET (non-2xx is `ConfigLoadFailed`, a failed request is `Network`).
- **Default config source** (`arg_parser::default_config_source`): used when no `/config` or `CONFIG` is given.

## Window behavior

- Log panel height: in the two-column layout the log is absolutely positioned inside its grid cell (`lg:absolute lg:inset-0`), so the row height is set only by the Site + Status column and the log panel matches it exactly; its content scrolls and `LogPanel` auto-scrolls to the newest entry. In the single-column layout it falls back to a `max-h-96` scroll area.
- The native window title starts as `datt-oh` (`tauri.conf.json`) and is replaced by `app.title` from the config once it loads (`setWindowTitle` in `src/lib/tauri.ts`, called from the installer store).
- `AppShell` observes its root element with a `ResizeObserver` and calls `fitWindowHeight`, which only ever grows the window's inner height when the content is taller than the window (capped to the screen's available height; width is left to the user). It never shrinks the window, so content changes (a shorter log, a removed error panel, the loading screen going away) leave the size alone; the user can still shrink it by hand. The root is `min-h-screen` and the footer has `mt-auto`, so the footer sticks to the bottom of the window; because fitting only grows (with 1px of slack for fractional heights), the full-height root does not feed back into the fit. `tauri.conf.json` sets the starting size (1080x640) and a small `minHeight` (300) so the user can shrink it manually.
- The header (with the window controls) sits in a sticky, full-width, blurred bar in `AppShell` (`sticky top-0 z-40`, negative horizontal margins to span the root padding) so it stays on top while the page scrolls. The bar is transparent at rest and only gets a blurred background and shadow once `window.scrollY > 0`, because a tinted bar over the fixed page gradient draws a visible hard edge; modal dialogs use `z-50`.
- Active-window border: `AppShell` tracks focus with `watchFocused` (`src/lib/tauri.ts`: subscribes to `onFocusChanged` and DOM `focus`/`blur` first, then reads `isFocused()`/`document.hasFocus()` as the initial value only if no event arrived yet, so focus gained during startup is not missed) and shows a fixed, click-through overlay (`border border-primary/50` plus a faint inset glow, `z-[60]` above dialogs) around the window only while it is focused. It is `rounded-lg` (8px, matching Windows 11's rounding of undecorated windows, otherwise the corners are clipped) and square while maximized. While maximized the overlay is pulled in 1px on every side (`inset: 1`), because under fractional display scaling the outermost pixel row can be clipped, which hid the bottom edge.
- The native title bar is disabled (`"decorations": false` in `tauri.conf.json`). `data-tauri-drag-region` is set on `body` and `#root` (so any empty space still drags) but deliberately not on `html`, because the page scrollbar belongs to `html` and dragging it would move the window. The attribute is also set on the page root, header, `main`, the action row, and the footer, so dragging any background area moves the window (the attribute is not inherited, so cards and controls do not drag; the header's logo/title/badge use `pointer-events-none` so clicks fall through to the header).
- While maximized, `Header` drops its `max-w-6xl` cap (prop `fullWidth`) so it spans the whole window; the rest of the page keeps its centered max width.
- `WindowControls` (in `src/components/WindowControls.tsx`) renders the right-aligned traffic lights — green maximize/restore (hover glyph `+` to maximize, `–` and label "Restore" while maximized, driven by the `maximized` prop), yellow minimize (hover glyph is a down caret SVG), red close — via `toggleMaximizeWindow`, `minimizeWindow`, and `closeWindow` in `src/lib/tauri.ts`. `fitWindowHeight` skips fitting while the window is maximized so it does not un-maximize it.
- While maximized, background drags are blocked so the window cannot be dragged (which would un-maximize it on Windows): `AppShell` tracks the maximized state via `watchMaximized` (initial `isMaximized()` + `onResized`), and a capture-phase `mousedown` listener on `window` stops the event before Tauri's `document` drag handler when the target has `data-tauri-drag-region`. Double-click is handled there too and calls `toggleMaximizeWindow`. Normal (non-maximized) dragging is untouched.
- Site dropdown: `SiteSelect` is a custom themed listbox (not a native `<select>`, whose OS-drawn popup can't be styled) with click, arrow/Home/End, Enter/Space, Esc and click-outside handling. The trigger itself turns into the type-to-filter text input while the list is open (typing on the closed trigger opens it pre-filtered). Filtering uses `fuzzyScore` (case-insensitive subsequence match with bonuses for prefix, word-start and consecutive/contiguous matches, short name weighted above the full label); matches are ordered best-first, the placeholder is hidden while filtering, and Enter picks the highlighted match. Each short name is shown as a badge (in the dropdown trigger and the list; the details area below shows the plain-text config site `id` as "Site ID" instead, not a badge) colored from a stable hash of the name (`src/lib/badgeColor.ts`: `hueFromText`, `badgeStyle`). It always renders, with a `----------` placeholder option (value `""`) first, so it is never empty even if no config loads. The store pre-selects a site only when `defaults.siteId` matches a configured site; otherwise `selectedSite` is `null` and `InstallButton` stays disabled.
- Status badge: `InstallerStatus` shows the phase label, except that in the `ready` phase with no site selected (dropdown on the placeholder) it shows an info-colored "Select a Site" instead of "Ready".
- Install confirmations: `install()` in `installerStore.tsx` runs plan → `confirming` (yes/no: site, UID, download URL) → `downloading` → `verifying` (`verifyInstaller`; a failed `passed` throws) → `confirming` (yes/no: path, size, SHA-256, signature, plus warnings when the signature is not `Valid`/`NotChecked` or no checksum is configured) → `running`. Questions are asked through the store's `ask()` promise and rendered by `ConfirmDialog` (modal, focus starts on No, Esc = No, Tab trapped, and `preventDefault` on Esc so `AppShell` does not also un-maximize). Declining at either point logs the cancellation and returns to `ready`; the downloaded file is kept.
- Keyboard shortcuts (a `keydown` listener in `AppShell`): `F11` calls `toggleMaximizeWindow`; `Esc` calls `restoreIfMaximized` (un-maximizes) (no-op when not maximized, and skipped when another handler already consumed the key via `preventDefault`: the site dropdown closing its list, `ConfirmDialog` answering No, or `FireworksShow` cancelling the show). Key repeat is ignored.
- Permissions required in `src-tauri/capabilities/default.json`: `core:window:allow-set-title`, `allow-set-size`, `allow-start-dragging`, `allow-close`, `allow-destroy` (the JS close-request handler destroys the window after it settles), `allow-minimize`, `allow-toggle-maximize`, `allow-unmaximize`, `allow-is-maximized`, `allow-is-focused`, plus `opener:allow-open-url` scoped to exactly `https://github.com/imthatguyhere/datt-oh` (the footer credit link; the official `tauri-plugin-opener` is registered in `lib.rs`, and `openExternal` in `lib/tauri.ts` wraps `@tauri-apps/plugin-opener`'s `openUrl`, falling back to `window.open` in a plain browser). Any other URL is refused by the capability.

- Resource badges: `ResourceBadges` (footer, bottom right; `AppShell` lays the footer out as a wrapping flex row: the cleanup button, the same gradient separator as the header, and the credit text on the left, the badges on the right) polls `getResourceUsage` every 2 s while the window is focused, skipping a tick if the previous call has not returned. It shows `CPU: app | total %` (green; `badge-outline` like the version badge, but in the mono font with each reading inside a fixed minimum width in `ch` (13 for CPU/GPU, 26 for RAM) so the badges never resize as the numbers change), `RAM: app | used / installed` (cyan; `formatBytes` in `lib/format.ts` picks B/KB/MB/GB/TB for the app figure and at least KB for the total) and `GPU: app | total %` (magenta); percentages use one decimal below 10 (`formatPercent`). Unavailable readings (no GPU counters, or running outside Tauri) show `–`. Tooltips (via `data-tip`) read `CPU Usage | Total`, `RAM Usage | Total Used / Total Installed` and `GPU Usage | Total`.
- Tooltips: `TooltipLayer` (mounted by `AppShell`) replaces the browser's native `title` tooltips with one themed floating label for any element carrying `data-tip` (`EffectsToggle` ("Cursor Effects: Full / Cursor Only / Off"), `CleanupButton`, `CopyButton`, `WindowControls`; the elements keep `aria-label` for accessibility). It shows after 350 ms of hover (immediately on keyboard `:focus-visible`), below the element, flips above when cramped, is clamped to the window with an 8 px margin, follows live `data-tip` changes via a `MutationObserver` (e.g. "Copied!"), and hides on pointer-down, key press, scroll, blur or when the pointer leaves. It is `pointer-events-none` and sits above the dialog and cursor frame (`z-80`).
- Glow style: `.fx-glow` in `src/styles.css` (unlayered, so it beats daisyUI's layered `.btn`/`.badge`) is the shared filled look: tone fill, lighter tone border, two-layer glow, and label/icon in the page background colour (`--color-base-100`) so it reads as punched out. A tone class sets `--fx`/`--fx-edge` (`fx-primary|accent|success|info|warning|error`); `fx-off` forces flat grey; `fx-keep` keeps the colour while `aria-disabled`; `fx-dim` is the muted, low-chroma variant used for the middle state of both header toggles (`EffectsToggle` cursor-only, `FireworksToggle` lite); `fx-pulse` pulses the glow (disabled under `prefers-reduced-motion`). Buttons lighten their fill and enlarge the glow on hover (no CSS `filter`, which promotes the element to its own layer and can soften its text); `aria-disabled`/`:disabled` elements go flat grey unless `fx-keep`; badges get a smaller glow. Used by: `EffectsToggle` and `FireworksToggle` (`fx-primary`, `fx-primary fx-dim` in the middle state, `fx-off` when off), `CleanupButton` (`fx-error`), `InstallButton` (tone by state: grey before a site is chosen, `fx-primary` when ready, `fx-accent fx-keep fx-pulse` while downloading/verifying/running, `fx-success fx-keep` when complete), the `ConfirmDialog` confirm button (`fx-primary`, or `fx-error` when `danger`), the status badge in `InstallerStatus` (tone per phase via `phaseBadge`; `fx-pulse` while working) The header version badge keeps its own outline style. The short-name badges inside the site dropdown deliberately keep their own derived colours.
- Themed cursor: while `fxEnabled`, `AppShell` adds the `fx-cursor` class to `<html>`, which activates the block at the end of `src/styles.css`: five generated SVG cursors (arrow 23×23 px, hand 18×21 px, fist 19×25 px, I-beam 20×20 px, not-allowed 23×23 px; each is drawn on a 32-unit grid with `preserveAspectRatio="none"` and sized via the SVG `width`/`height`, so the hand and fist are non-uniformly scaled; purple→cyan gradient with a dark outline and a soft purple halo) stored in CSS variables (`--cur-arrow`, `--cur-hand`, `--cur-fist`, `--cur-text`, `--cur-no`, each with a native fallback) and assigned with `!important` rules whose order decides precedence (base arrow; I-beam for text elements; arrow again for `.select-none` and `[data-tauri-drag-region]`; hand for buttons/links/`[role=button|option|combobox]`/`.cursor-pointer`, with descendants inheriting; I-beam for text inputs; not-allowed for `:disabled`, `[aria-disabled=true]`, `.cursor-not-allowed`; and while `<html>` has `.fx-dragging` everything shows the grabbing fist). `CursorFx` sets `.fx-dragging` on a left press directly on a `[data-tauri-drag-region]` element when the window is not maximized (`canDrag`), and ends the press (pressed look, `.fx-dragging`) on mouse-up, on the next `pointermove` with `buttons === 0`, when the reticle hides, on unmount, and by polling `is_left_mouse_down` every 50 ms from the moment of the press, which is what catches a drag released without moving the pointer (the native drag swallows `mouseup`). Poll answers are tagged with a generation counter so a late answer from a finished press cannot end a newer one. The browser's own cursor logic still chooses which applies, so behaviour matches the native cursor; turning the effects off removes the class and restores the Windows cursor. To change a cursor's look, edit its SVG and re-encode it into the variable.
- Reticle trail: `CursorFx` also draws, from the same `requestAnimationFrame` loop, three afterimages (`GHOSTS`: each chases the one before it, the first chases the reticle, with 60 ms easing; opacity 0.46/0.30/0.16 and blur 1.5/3/5 px, each fading in over `GHOST_FADE_PX` as it separates from the reticle so they vanish at rest) and a conical, diffused streak (`STREAK_*` constants, peak opacity 0.75; a point at the real pointer widening to `STREAK_BASE_PX` at the reticle's centre; a blurred outer box around a clip-path inner box; the outer box pivots about its top-left corner and is lifted by half its height before rotating, so the point stays on the pointer-to-reticle axis at every angle; its fat end is capped with a circle (diameter = the cone's height, centred on the reticle's centre) so the end is round, matching the reticle, rather than flat; since a filter runs before clip-path and would otherwise cut the blur off), shown only while the pointer is outside the reticle (lagging, or snapped onto a target away from the pointer). They sit under the reticle (`z-69`), are hidden whenever the reticle hides, and are skipped entirely under `prefers-reduced-motion`.
- Dropdown framing: while the site dropdown is open it contains a transparent search `<input>`; `pickTarget` therefore promotes any hit inside a `[role=combobox]` to the combobox itself, so the whole box stays framed. A capture `keydown` handler also re-targets the combobox and restarts the `fx-blink` animation (`.cursor-fx[data-blink]` in `styles.css`, restarted by removing the attribute, forcing a reflow and re-adding it) for every printable key, Backspace and Delete pressed inside it, which also covers the first character typed on the closed dropdown (that one never produces an `input` event).
- Drag regions: only elements that should move the window carry `data-tauri-drag-region`; the footer credit text deliberately does not, so it can be selected without dragging the window.
- Cursor effects: `CursorFx` (mounted by `AppShell` while enabled) is a `pointer-events-none` fixed overlay driven by a `requestAnimationFrame` loop that writes transform/size/radius straight to the DOM (no React renders on mouse move; the loop stops while hidden). It eases (`EASE_MS` = 70 ms time constant) toward either a 30 px reticle centred on the pointer, the bounding box of the hovered element, padded by `PAD_X` = 4 px on each side horizontally and `PAD_Y` = 4 px vertically matching `TARGET_SELECTOR` (`button, a[href], input, textarea, select, img, [role=combobox], [role=option], [role=button], .badge, [data-fx]`; `[inert]` subtrees are ignored, but disabled controls are still targets (our buttons use `aria-disabled` rather than the `disabled` attribute, so the browser treats them like normal elements for hover and hit-testing); add `data-fx` to opt in other elements), or, when the pointer is over (within 3 px of) an element's own text such as a heading, label or value, a tight frame (`TEXT_PAD_X` = 8 px each side, `TEXT_PAD_Y` = 2 px) around that text via a `Range` over its direct text nodes. The effect listens to `pointermove` (which still fires over disabled controls). Targets must receive pointer events, so `InstallButton`, `CleanupButton` and `CopyButton` use `aria-disabled` + a guarded `onClick` + `tabIndex=-1` instead of `disabled` (no `pointer-events: none`, so they are not drag regions and can be framed; daisyUI's `.btn` styles `[aria-disabled=true]` with `pointer-events: none` too, so `InstallButton` overrides it with an inline `pointerEvents: auto`), so the header title/subtitle/version badge are `data-tauri-drag-region` elements rather than `pointer-events-none` (the logo image is not a drag region). `data-mode` (`free`/`target`), `data-visible` and `data-pressed` drive the Tailwind styling (spinning dashed ring when free, cyan corner brackets when targeting, on mouse-down the border and the dashed ring switch to magenta with an extra glow, while the cyan corner brackets stay cyan (no scale, so the frame never jumps inward); because a press on a window-drag region starts a native drag that swallows `mouseup`, the pressed state also ends on the next `pointermove` reporting `buttons === 0`, and whenever the reticle hides). Visible only while `focused` (the single focus source from `AppShell`'s `watchFocused`, which merges native Tauri and DOM focus; `CursorFx` deliberately keeps no focus tracking of its own, since a second copy can get stuck when WebView2 skips a DOM `focus` event) and the mouse is inside the window; scrolling re-picks the element under a still pointer. `EffectsToggle` (header, before a gradient separator and the window controls) cycles `fxMode` in `AppShell` through three states, persisted in `localStorage` key `datt-oh.cursorFx` (`"full"` default, `"cursor"`, `"off"`; the older `"on"` reads as `full`): **full** = themed cursor (`fx-cursor` class on `<html>`) plus `CursorFx` with `reticle` true (frame, afterimages, streak, typing blink); **cursor only** = themed cursor plus `CursorFx` with `reticle` false, which still runs the press tracking so the grabbing fist and the OS button polling keep working but draws nothing and skips target picking; **off** = neither, so the normal Windows cursor returns. Glowing purple button in full mode (saturated lighter-purple border, cursor-arrow icon, glow grows on hover); a muted greyed purple (`fx-dim`: low-chroma fill, weaker glow) in cursor-only mode; flat grey with a diagonal slice and no glow when off.
- Fireworks show: `FireworksShow` (`src/components/FireworksShow.tsx`) is a decorative, click-through, `aria-hidden` overlay that `AppShell` mounts when `phase` changes to `complete` (only `runAt` sets that, after a successful install). `AppShell` holds the running show in state and unmounts it when the component calls `onDone` (at the end of the show, or when Esc is pressed, which is handled first so it does not also restore a maximized window); the show is skipped when `prefers-reduced-motion: reduce` matches. Clicking the header logo 10 times within 5 s (`LOGO_CLICKS_NEEDED` / `LOGO_CLICK_WINDOW_MS` in `AppShell`, counted by `onLogoClick`) also starts the show, with the banner "You Click Fast!" instead of "Install Complete". `FireworksToggle` (header, left of `EffectsToggle`) cycles the show mode through `full`, `lite` (default, the muted `fx-dim` look) and `off` (grey with a slice), persisted in `localStorage` key `datt-oh.showMode` and passed to `FireworksShow` as `mode` when the show starts: `full` plays everything; `lite` drops the bottom fountains and side tubes and keeps about 35% (`LITE_KEEP`) of the regular fireworks; `off` shows only the banner and the final smiley. The header logo image is not a `data-tauri-drag-region` (the title text and header background still drag the window).
- Fireworks internals: `FireworksShow` runs one full-window `<canvas>` (device-pixel ratio capped at 2) from a single `requestAnimationFrame` loop and a `Scene` of plain arrays (no React renders). Layers, back to front: dimmed backdrop, braindance pixel surface (`drawSurface`), falling data streams (`drawStreams`), drifting background pixels, flood-light cones (`drawCones`), eight sweeping lasers, then (full mode only) fountain nozzles and RGB side tubes (`drawNozzles`, `drawTubes`), the top light string (`drawLights`), flashes, shockwave rings, sparks, the smiley, and rocket heads, all drawn additively. Rockets come from `buildSchedule` (steady stream, then a finale barrage; `lite` keeps `LITE_KEEP` of them, `off` has none) and burst via `explode` into nine shapes; the bottom fountains (`emitFountains`, scripted by `JET_SHOTS`) feed the same particle list. When things calm down (or at `SMILEY_LATEST_S`) the grand-finale rocket (`launchSmiley`) bursts into the blurple smiley (`burstSmiley`, animated by `updateDots`/`drawDots`), which hangs, then falls and fades the backdrop out before `onDone` fires. The particle cap starts at `MAX_PARTICLES` and shrinks toward `MIN_PARTICLES` while frames are slow; `SHOW_HARD_END_S` is the last-resort end. The banner is the `.fx-banner` class in `styles.css` (glitch text with RGB-split `::before`/`::after` copies taken from `data-text`).
- Other components: `Header` (logo, config title/subtitle, `v<version>` badge, then `FireworksToggle`, `EffectsToggle`, a separator and `WindowControls`), `InstallerStatus` (phase badge via `phaseLabel`/`phaseBadge`, plus installer URL, save path and exit code once known), `InstallButton` (label `Install Agent` / `Downloading...` / `Verifying...` / `Installing...` / `Install Complete`; disabled while busy, confirming, loading, complete or with no site), `LogPanel` (log entries as `[time] message`, auto-scroll, `CopyButton` for the whole log), `ErrorPanel` (`role=alert` banner for `error`, nothing when absent), `CopyButton` (clipboard write, check mark and "Copied!" tooltip for 1.2 s; `aria-disabled` while the text is empty), `SiteSelect`'s "Site Name", "Site ID" and "Datto UID" detail rows each with a `CopyButton` (a dash when no site is selected), and `styles.css`: `.glow-panel` (glass card), themed scrollbars, the warpburple daisyUI theme, the `.fx-*` glow classes, `.cursor-fx[data-blink]`, `.fx-banner` and the `html.fx-cursor` cursor block. Comments in `styles.css`, `index.html` and the components follow the repo's `//=--` / `/*=-- */` / `<!--=-- -->` style.
- Cleanup prompts: `promptDeleteInstaller(savePath, message)` in `installerStore.tsx` is the single "Delete the downloaded installer?" dialog (its confirm button is red via `ConfirmRequest.danger`) (no-op when no file exists; never throws). It is called by `runAt` after every installer run (success, non-success exit code, or launch failure, which is now caught in `runAt` and logged as `Install failed: …`), by the exit handler, and by `cleanup()`, which backs the `CleanupButton` (glowing red paint-brush button like the effects toggle: error-red fill, saturated lighter-red border, `text-base-100` icon so it reads as punched out, themed glow that grows on hover, left of the footer, greyed when disabled, tooltip "Cleanup Old Install Files", disabled while loading/busy/confirming) and logs `Nothing to clean up at <path>` when the file is absent and shows a notice dialog (`ConfirmRequest.notice` + `autoAcknowledgeSeconds: 15`): a single **Acknowledge [Ns]** button whose countdown lives in `ConfirmDialog`'s effect keyed on the open request, so any early close (click, Esc, unmount) clears the interval, and reaching zero answers yes by itself. Only the installer file at the save path is deleted.
- Exit cleanup: `installerStore.tsx` registers `onCloseRequested` (via `lib/tauri.ts`) once the save path is known. On a close request it skips the prompt while `downloading`/`verifying`/`running` or while another dialog is open; otherwise, if `installer_exists`, it asks "Delete the downloaded installer?" and calls `delete_installer` on yes. Errors are logged and never block exit; a second close request while the prompt is open is prevented.

- Startup paint: to avoid a white flash, the window has `backgroundColor: "#0b0818"` and `theme: "Dark"` in `tauri.conf.json` (so the native webview is dark before any page paints), and `index.html` carries an inline dark style plus a pure-CSS spinner inside `#root` that shows until React mounts and replaces it (the app's own "Loading configuration..." screen then takes over). The colour appears in both places and must be kept in sync. `AppShell` keeps the loading screen up for at least `MIN_SPLASH_MS` (1.5 s, measured from page load via `performance.now()`) even if the config loads sooner, and holds back the `ConfirmDialog` until then so no prompt appears over the spinner.

## Build and release packaging

- Frontend: `npm run build` runs `tsc` then `vite build`, emitting to `dist/`.
- Backend: `cargo build` via `tauri build`. `build.rs` invokes `tauri_build::try_build` with a custom Windows manifest (`src-tauri/windows-app-manifest.xml`, `requestedExecutionLevel=requireAdministrator`, Common-Controls v6 kept) only when `PROFILE=release`, so the release app elevates at launch and the spawned installer inherits admin rights (otherwise `Command::new` fails with os error 740). Debug builds (`tauri dev`) use the default non-elevated manifest so the app starts from a normal terminal; running the installer from them fails with os error 740.
- `src-tauri/tauri.conf.json` wires `devUrl` (dev server) and `frontendDist: ../dist` (production).
- `crate-type = ["lib", "staticlib"]` — `cdylib` is intentionally omitted because it triggers the GNU linker's export-ordinal limit on Windows.
- Branding lives in `resources/`: `logo.webp` (square) is the header logo, favicon, and source for `npx tauri icon resources/logo.webp`, which generates the icons in `src-tauri/icons/`; `logo.ico` is then copied over `src-tauri/icons/icon.ico`. This is automated by `scripts/tauri.mjs` (the `tauri` npm script): on `dev`/`build` it hashes both logo files, compares against `src-tauri/target/.logo-hash`, and when they differ regenerates the icons, copies the `.ico`, and runs `cargo clean -p datt-oh` (Cargo does not detect icon-only changes because `generate_context!()` embeds them). `npm run sync` runs the version and icon steps without launching Tauri.
- The release binary uses `windows_subsystem = "windows"` (no console window).
- `[profile.release]` in `Cargo.toml`: `codegen-units = 1`, `lto = true`, `opt-level = "z"`, `panic = "abort"`, `strip = true` (small binary). `windows` (0.101, features `Win32_System_Performance` and `Win32_Foundation`) is a Windows-only dependency used for the GPU counters. `reqwest` uses `native-tls` with default features off.
- Versioning: `src-tauri/Cargo.toml` `package.version` is the single source of truth. `tauri.conf.json` omits `version`, so Tauri falls back to Cargo's for the bundle and for `getVersion()` (shown in the UI header badge). `scripts/tauri.mjs` (`syncVersion`) copies that version into `package.json` and the two root entries of `package-lock.json` on every `dev`/`build` (and `npm run sync`), using targeted text replacement so formatting is untouched. `package.json`'s version is therefore an output, never an input.

## main.rs

Binary entry point.

- `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` hides the console in release.
- `fn main()` delegates to `datt_oh_lib::run()`.

## lib.rs

Library entry point and orchestration.

- **`AppState`** — managed Tauri state holding `startup: StartupArgs`, `config_source: Option<String>`, `log_path: String`.
- **`run()`** — loads `.env`, resolves startup args (`std::env::args().skip(1)`), computes `log_path` (`/logPath` or `default_log_path()`) and `config_source` (`/config` or `default_config_source()`), logs `datt-oh starting...` and the mode, then branches:
  - silent (`startup.silent` or `mode == Silent`) → `run_silent` then `std::process::exit(code)`
  - ui → builds the `tauri::Builder` with the opener plugin, `.manage(state)`, `.manage(ResourceMonitor::new())`, and the command handler (`get_startup_context`, `load_config`, `download_installer`, `verify_installer`, `installer_exists`, `delete_installer`, `run_installer`, `build_install_plan`, `install_agent`, `is_left_mouse_down`, `get_resource_usage`). Panics if the Tauri app cannot start.
- **`run_silent`** — builds a tokio runtime (panics if it cannot) and blocks on `run_silent_async`.
- **`run_silent_async`** — the silent install flow: load config → resolve site (`/site` or `defaults.siteId`, case-insensitive match; `/siteUid` overrides the config UID) → build plan (`silent: true`) → download → verify → run → map the result to an exit code. Early exits written to the log: `2` no config source, `6` no site and no default, `7` unknown site id (the available ids are logged) or empty site UID, `9` configured-SHA-256 mismatch. Backend errors use `AppError::exit_code`. Success codes are `installer.successExitCodes` (default `[0, 3010]`); `0` is returned on success (a reboot request is logged), otherwise the installer's own exit code if positive, else `9`.

## commands/

Tauri `#[tauri::command]` surface.

### `config.rs`

- `get_startup_context` → `StartupContext` (mode `"silent"`/`"ui"`, `silentUsed`, config source, overrides, log path); the mode is `silent` when the flag or `mode=silent` was given.
- `load_config(config_source)` → `AppConfig` (validated; `config_source` is a path or `http(s)` URL).

### `installer.rs`

- `download_installer(url, save_path)` → `DownloadResult`.
- `verify_installer(state, save_path, expected_sha256)` → `VerifyResult` (logs hash and signature).
- `installer_exists(save_path)` → `bool` (regular file present; used for the leftover-installer prompt, shown at startup and again when Install Agent is pressed (after the plan is built, before the download confirmation; running the existing file ends the flow, deleting it or declining both continues to a fresh download), whose save path the frontend resolves from the `/savepath` override or `installer.defaultSavePath`).
- `delete_installer(state, save_path)` → removes a regular file only (errors otherwise) and logs it.
- `run_installer(save_path, args, success_codes)` → `InstallResult` (`success_codes` defaults to `[0, 3010]`).
- `build_install_plan(state, request)` → `InstallPlan` (reloads the config, applies the startup overrides, `silent: false`; validates before any download).
- `install_agent(state, request)` → `InstallResult` (high-level: plan + download + verify + run, logging each step with redacted args; a configured-hash mismatch returns `InstallerFailed` before running).
- `load_state_config` helper reloads config from the resolved `config_source`.

### `resources.rs`

- `get_resource_usage(monitor)` → `ResourceUsage` (async, so the sampling runs on the async runtime rather than blocking the UI thread). Polled every 2 s by `ResourceBadges` while the window is focused.

### `input.rs`

- `is_left_mouse_down()` → `bool`: whether the primary mouse button is physically down right now (Win32 `GetAsyncKeyState`, honouring the swap-buttons setting via `GetSystemMetrics(SM_SWAPBUTTON)`; always `false` off Windows). It is one of two places with `unsafe` code (the other is the GPU counter in `resource_monitor.rs`): two value-only FFI calls into `user32`. The frontend (`isLeftMouseDown` in `lib/tauri.ts`) polls it every 50 ms during a press because a native window drag swallows `mouseup`.

## services/

### `arg_parser.rs`

- `parse_args` — Windows-style arg tokenizer (key/value, flags, quoted values) into a lower-cased `HashMap`.
- `resolve_startup` — merges CLI and env into `StartupArgs`; `extra_args` is split on whitespace (`split_args`).
- `get_str` (first non-empty CLI key, then env var) and `env_bool` (`1`/`true`/`yes`/`on`) are the internal lookups.
- `default_config_source` — first existing of `config.json` next to the executable, `config.json` in the working directory, then `../config.json` (for `tauri dev`, which runs from `src-tauri/`).
- `default_log_path` — `%ProgramData%\datt-oh\logs\installer.log`.

### `config_loader.rs`

- `load_config` — trims the source, reads a local file (`load_local`) or fetches an HTTP(S) URL (`load_remote`), parses JSON (`ConfigInvalid` on failure), then validates.
- `validate_config` — non-empty sites, non-empty and unique (case-insensitive) ids, non-empty URL-safe site UIDs (via `is_valid_site_uid`).

### `downloader.rs`

- `download_installer` — creates parent dirs, streams the body chunk by chunk to the destination, rejects non-success HTTP and zero-byte files (`DownloadFailed`), returns a `DownloadResult` with size/duration. Directory/file errors are `FileSystem`. A partial file is not removed on failure.

### `verifier.rs`

- `verify_installer(save_path, expected_sha256)` → `VerifyResult` — rejects a missing/empty file, streams a SHA-256 (`sha2` crate, in `spawn_blocking`), compares it case-insensitively to `expected_sha256` when one is configured (`passed = false` only on a mismatch), and reads the Authenticode status/signer via `powershell.exe Get-AuthenticodeSignature` (path passed through the `DATTOH_VERIFY_PATH` env var, never interpolated; hidden window via `CREATE_NO_WINDOW`). Non-Windows builds, or a PowerShell failure, report `NotChecked`. Internal helpers: `sha256_file` (64 KiB streaming hash) and `authenticode` (`cfg(windows)` and non-Windows variants). A signature that is not `Valid` is informational: the UI shows it as a warning and the user decides.

### `process_runner.rs`

- `run_installer` — verifies the file exists, runs it directly via `tokio::process::Command` (no shell), captures stdout/stderr and exit code, and treats configured success codes (default `[0, 3010]`) as success. `reboot_required` is set whenever the exit code is `3010`, whether or not it is a success code. A missing file is `FileSystem`; a launch failure is `InstallerFailed`; no exit code (killed by signal) is a non-success with `exitCode: null`.

### `resource_monitor.rs`

- `ResourceMonitor` (managed Tauri state, created in `lib.rs`) owns a `sysinfo::System` and, on Windows, a PDH query for `\GPU Engine(*)\Utilization Percentage`, behind one mutex. CPU figures are deltas between refreshes, so the same instance is reused; it primes itself at startup and the first real sample after startup reads about 0 %.
- `sample()` → `ResourceUsage` (`camelCase`: `cpuApp`, `cpuTotal`, `ramApp`, `ramTotal`, `ramCapacity`, `gpuApp`, `gpuTotal`). "App" is the whole process tree rooted at this process (`process_tree` repeats until no new descendants are found, so the WebView2 browser, renderer, GPU and utility processes are all included and nothing else is). CPU: per-process `cpu_usage()` summed and divided by the logical core count, so it is a share of the whole machine; total is `global_cpu_usage()`. RAM: summed working-set bytes (shared pages can be counted in more than one process, so this slightly overstates); total is system memory in use, and `ramCapacity` is installed RAM (`total_memory()`). GPU, like Task Manager: each physical engine's load is the sum over processes and the figure is the busiest engine, for this app's pids and for all pids; `gpuApp`/`gpuTotal` are `None` when the counter cannot be opened (or off Windows), and the frontend shows `–`.
- The `gpu` submodule is the only other `unsafe` code besides `commands/input.rs`: PDH calls with a PDH-sized 8-byte-aligned buffer, and an `unsafe impl Send` for the handle wrapper justified by the monitor's mutex.

### `install_planner.rs`

- `InstallPlanInput` — borrowed inputs (`site_id`, the optional site UID/platform/installer URL/save path overrides, `extra_args`, `silent`). `DEFAULT_DOWNLOAD_URL_TEMPLATE` — `https://{{platform}}.rmm.datto.com/download-agent/windows/{{siteUid}}`.
- `build_install_plan` — resolves the site by id (case-insensitive; `InvalidSite`), validates the site UID (`is_valid_site_uid`: letters, digits, `-`), builds the download URL (an `installerUrl` override wins; otherwise `installer.downloadUrlTemplate` or `DEFAULT_DOWNLOAD_URL_TEMPLATE`, with the platform from override → `installer.platform`, else `PlatformMissing`; an invalid platform is `ConfigInvalid`), takes the save path from the override or `installer.defaultSavePath` (else `SavePathMissing`), then appends raw extra args (deduplicated). The plan's `mode` is `silent` or `ui` from `InstallPlanInput.silent`. No site argument is passed to the installer; the site binding lives in the download URL.
- `apply_template` — substitutes `{{platform}}`, `{{siteUid}}`, `{{id}}`, `{{shortName}}`, `{{displayName}}`.
- `is_valid_site_uid` / `is_valid_platform` — character allow-lists, since both values are placed in a URL.
- Unit tests cover default template expansion, missing platform, and unsafe site UIDs.

### `logging.rs`

- `load_dotenv` — loads `.env` from candidate paths (`../.env`, `.env`, `<exe-dir>/.env`).
- `write_log` — appends `[<ISO-8601 UTC>] <LEVEL> <message>` to the log file (creating parents); failures are ignored. `load_dotenv` stops at the first existing candidate.
- `redact_args` / `redact_arg` — masks values whose key contains a sensitive token (password/secret/token/key/apikey/auth/credential).
- `timestamp` / `civil_from_days` — dependency-free UTC ISO-8601 timestamp.

## models/

### `models/config.rs`

`AppConfig`, `AppSection` (`title`, `subtitle`, `theme`), `InstallerSection`, `DefaultsSection`, `SiteConfig`, `AppMode`. JSON uses camelCase keys (`platform`, `downloadUrlTemplate`, `siteUid`, etc.). Two fields are parsed but not currently used by any code: `app.theme` and `installer.defaultMode`. `installer.sha256` is used: when set, the downloaded file's SHA-256 must match it (case-insensitive) or the install aborts.

### `errors.rs`

`AppError` (thiserror) with `category()`, `exit_code()`, and a manual `Serialize` impl emitting `{ category, detail }` for the frontend. `ErrorCategory` enumerates config/validation/download/filesystem/installer/argument/site/network/unknown (`Validation` is reserved and never produced; `MissingRequiredArgument` is likewise not currently produced).

| Variant | Category | Exit code |
| --- | --- | ---: |
| `ConfigPathMissing`, `ConfigLoadFailed` | config | 2 |
| `ConfigInvalid` | config | 3 |
| `MissingRequiredArgument`, `PlatformMissing`, `SavePathMissing` | argument | 6 |
| `InvalidSite`, `InvalidSiteUid` | site | 7 |
| `DownloadFailed` | download | 8 |
| `Network` | network | 8 |
| `FileSystem` | filesystem | 5 |
| `InstallerFailed` | installer | 9 |
| `Unknown` | unknown | 1 |

### `models/installer.rs`

DTOs for the Tauri boundary: `StartupContext`, `InstallRequest`, `InstallPlan`, `DownloadResult`, `VerifyResult` (`fileSize`, `sha256`, `sha256Matches`, `signatureStatus`, `signer`, `passed`), `InstallResult` (all `camelCase`).

### `models/startup.rs`

`StartupArgs` — resolved CLI/env startup values (`mode`, `silent`, `config`, `installer_url`, `save_path`, `site`, `site_uid`, `platform`, `extra_args`, `log_path`).

## Frontend: `src/lib/`

Thin, mostly pure helpers; none of them touch the filesystem, downloads or processes directly (the backend does).

### `types.ts`

Mirrors the backend DTOs and config shapes (all JSON keys are camelCase): `AppMode` (`"ui" | "silent"`), `AppSection` (`title`, `subtitle`, `theme`), `InstallerSection` (`platform`, `downloadUrlTemplate`, `defaultSavePath`, `defaultMode`, `successExitCodes`, `sha256`), `DefaultsSection` (`siteId`), `SiteConfig` (`id`, `shortName`, `displayName`, `siteUid`), `AppConfig`, `StartupContext` (resolved mode, `silentUsed`, config source, overrides, `extraArgs`, `logPath`), `InstallRequest` (`siteId`), `InstallPlanRequest` (same shape; unused by the frontend), `InstallPlan`, `DownloadResult`, `VerifyResult`, `InstallResult` and `ResourceUsage`. `app.theme` and `installer.defaultMode` are parsed but not used.

### `tauri.ts`

The only module that talks to Tauri. Window helpers swallow errors so the UI also works in a plain browser; command wrappers call `invoke` and let errors propagate.

- Window: `setWindowTitle` (also sets `document.title`), `fitWindowHeight` (grow-only, capped to the screen, skipped while maximized, 1 px slack), `closeWindow`, `minimizeWindow`, `toggleMaximizeWindow`, `restoreIfMaximized`, `watchMaximized` (initial state plus `onResized`), `watchFocused` (native focus events merged with DOM `focus`/`blur`), `onCloseRequested` (close handler; returns an unsubscribe) and `openExternal` (`openUrl`, falling back to `window.open`).
- Polling commands (return `null` on failure): `getResourceUsage` (`get_resource_usage`) and `isLeftMouseDown` (`is_left_mouse_down`).
- Version: `getAppVersion` (binary version from `Cargo.toml`).
- Install commands: `getStartupContext`, `loadConfig(configSource)`, `downloadInstaller(url, savePath)`, `verifyInstaller(savePath, expectedSha256?)`, `installerExists`, `deleteInstaller`, `runInstaller(savePath, args, successCodes?)`, `buildInstallPlan(request)` and `installAgent(request)` (the backend's one-call plan + download + verify + run; the UI does not use it because the store drives each step to show confirmations).

### `errors.ts`

`extractErrorMessage(err)` turns any thrown value into display text: `null`/`undefined` is `"Unknown error"`, a string is returned as is, an `Error` gives its `message`, a backend `AppError` (`{ category, detail }`) gives `[category] detail`, an object with `message` gives that, otherwise JSON (or `String(err)`). `TauriError` is the internal shape for the backend error.

### `format.ts`

`formatBytes(bytes, minUnit = 0)` picks the largest unit (B, KB, MB, GB, TB) that keeps the value under 1024, not below `minUnit`; whole numbers for bytes and values of 100 or more, one decimal otherwise. `formatPercent(value)` gives one decimal below 10, otherwise a whole number, with no percent sign. `BYTE_UNITS` is the unit table.

### `badgeColor.ts`

`hueFromText(text)` is an FNV-1a hash of the trimmed, lower-cased text modulo 360, so a name always gets the same hue. `badgeStyle(text)` returns inline `oklch` background, text and border colors for that hue (dark tinted fill, light text), used by the site badges.

### `validation.ts`

`findSite(config, siteId)` is a trimmed, case-insensitive id lookup. `validateConfig(config)` returns human-readable errors (non-empty `sites`, ids present and unique ignoring case, non-empty `shortName`, `displayName` and `siteUid`); the siteUid character check lives in the backend. Neither is currently called by the UI; the Rust backend validates the config on load.

## Frontend: `src/state/installerStore.tsx`

The installer state machine, exposed as React context (`InstallerProvider`, read with `useInstaller()`, which throws outside the provider). `App.tsx` wraps `AppShell` in the provider and `main.tsx` mounts `App` in `React.StrictMode` (hence the cancel guards below).

- **Types**: `InstallPhase` (`loading`, `ready`, `confirming`, `downloading`, `verifying`, `running`, `complete`, `failed`), `LogLevel` (`info`, `error`, `success`), `LogEntry` (`id`, `time`, `level`, `message`), `ConfirmRequest` (title, message, optional `details` rows, `warnings`, `danger`, `notice`, `autoAcknowledgeSeconds`; confirm/cancel labels) and the internal `InstallerContextValue`. `nextLogId` is a module counter for log ids.
- **Exposed value**: `phase`, `startup`, `appVersion`, `config`, `error`, `selectedSite` (`null` for the placeholder), `plan`, `result`, `logs`, `confirm`, plus actions `answerConfirm`, `selectSite`, `install`, `reset`, `cleanup`.
- **Startup (`init` effect)**: `getStartupContext`, then `getAppVersion` (failures ignored), then, if there is no config source, `failed` with an explanatory error; otherwise `loadConfig`, set the window title from `app.title`, pre-select `defaults.siteId` only when it matches a configured site (exact id), set `ready`, and run `handleExistingInstaller` on `startup.savePath ?? installer.defaultSavePath`. Results are dropped if the effect was cancelled (StrictMode double mount; the start logs come after the cancel check so they appear once). A config failure logs `Failed to load config` and sets `failed`; a leftover-installer failure logs a separate message and also sets `failed`.
- **Phase flow**: `loading` -> `ready` -> `confirming` (start) -> `downloading` -> `verifying` -> `confirming` (run) -> `running` -> `complete` or `failed`. Declining either confirmation returns to `ready` (a downloaded file is kept). `selectSite` clears plan, result and error and turns `failed` into `ready`; `reset` does the same for any phase. A SHA-256 mismatch against `installer.sha256` throws (-> `failed`). `install()` first builds the plan on the backend, then offers an installer already on disk via `handleExistingInstaller` (running it ends the flow; deleting it or declining both continues to a fresh download). Success codes come from `installer.successExitCodes`, default `[0, 3010]`.
- **Helpers**: `ask(request)` shows a dialog and resolves with the answer (the resolver is held in a ref); `answerConfirm(yes)` resolves and closes it; `addLog` builds the entry (and takes its id) outside the state updater so StrictMode replays cannot duplicate keys; `verifyWarnings(v)` flags a signature that is not `Valid` (a separate message for `NotChecked`) and a missing configured hash; `verifyDetails(path, v)` builds the file, size, SHA-256, signature and signer rows.
- **`runAt(savePath, args, successCodes)`**: sets `running`, calls `runInstaller`, stores the result, sets `complete` (log notes a possible reboot when `rebootRequired`) or `failed` (non-success exit code, or a launch failure caught and logged as `Install failed`), then always calls `promptDeleteInstaller`.
- **`promptDeleteInstaller(savePath, message)`**: returns `none` (no file; nothing asked), `deleted` or `kept` (declined, or the delete failed and was logged); never throws and leaves the phase alone.
- **`handleExistingInstaller(savePath, extraArgs, cfg, isCancelled)`**: returns `none`, `ran`, `deleted`, `kept` or `cancelled`. It verifies the file (phase `verifying`), logs hash and signature, and when `passed` asks to run it (extra args deduplicated; `ran`); otherwise (or when declined) it asks to delete, then sets `ready`. A hash mismatch is never offered for install.
- **Exit handler**: once a save path is known, `onCloseRequested` is registered (refs `phaseRef` and `exitPrompting` keep it current without re-registering). It skips the prompt while `downloading`, `verifying` or `running` or while a dialog is open, prevents a second stacked prompt, and otherwise calls `promptDeleteInstaller`. Failures never block exit.
- **`cleanup()`**: backs the cleanup button; with no save path it only logs, with no file it logs and shows a notice dialog (`notice`, `autoAcknowledgeSeconds: 15`).

## Frontend entry and build config

- `src/main.tsx`: mounts `App` in `React.StrictMode` and imports `styles.css`. `src/App.tsx`: `InstallerProvider` around `AppShell`. `src/vite-env.d.ts`: references Vite's client types.
- `vite.config.ts`: React and `@tailwindcss/vite` plugins; `clearScreen: false`; fixed dev port 1420 with `strictPort`; when `TAURI_DEV_HOST` is set the server binds to it with HMR over `ws` on port 1421, otherwise `host` is off; `src-tauri/` is excluded from watching.
- `package.json` scripts: `dev` (Vite only), `build` (`tsc && vite build`), `preview`, `typecheck` (`tsc --noEmit`), `tauri` (`node scripts/tauri.mjs`), `sync` (`node scripts/tauri.mjs --prepare-only`), `sites` and `configurator` (`node scripts/sites-generator.ts`).
- `.env.example` documents the supported variables (`MODE`, `SILENT`, `CONFIG`, `PLATFORM`, `INSTALLER_URL`, `SAVE_PATH`, `SITE`, `SITE_ID`, `SITE_UID`, `EXTRA_ARGS`, `LOG_PATH`) and the generator-only `DATTO_API_KEY`, `DATTO_API_SECRET`, `SITES_OUT`. `outline.md` is the original design outline (how Datto RMM differs from the VSA 9 predecessor, flow, open items).

## Developer tooling: `scripts/tauri.mjs`

Wrapper around the Tauri CLI, run through `npm run tauri` / `npm run sync`. Plain Node ESM. With `dev` or `build` as the first argument it runs `syncVersion` and `syncIcons` and then forwards all arguments to `node_modules/@tauri-apps/cli/tauri.js`; `--prepare-only` runs the two sync steps and stops; anything else is forwarded unchanged.

- `run(cmd, args, cwd)`: `spawnSync` with inherited stdio; exits the process with the child's status on failure.
- `logoHash()`: SHA-256 over `resources/logo.webp` and `resources/logo.ico`.
- `syncIcons()`: requires both logo files; skips when the hash equals `src-tauri/target/.logo-hash` and `icon.ico` exists; otherwise runs `tauri icon resources/logo.webp`, copies `logo.ico` over `src-tauri/icons/icon.ico`, runs `cargo clean -p datt-oh` and stores the new hash.
- `readCargoVersion()`: reads `package.version` from `src-tauri/Cargo.toml` (the single source of truth).
- `writeVersion(file, version, count)`: replaces the first `count` `"version"` values in a file by text substitution (formatting preserved); `syncVersion()` applies it to `package.json` (1) and `package-lock.json` (2, the root entries).

## Developer tooling: `scripts/sites-generator.ts`

Run by `npm run sites` / `npm run configurator` (`node scripts/sites-generator.ts`; Node 22.18+ runs TypeScript directly). Not part of the app. Exports `toConfigSites` and the `NameOverride` type so they can be imported for checks; `main` only runs when the file is executed directly. Helpers: `flag(name)` reads `--name value` / `--name=value`, `firstNonBlank(...)` returns the first non-blank candidate, `normalizeKey` unifies dash styles/spacing/case for override matching. Flow: load `.env`, resolve the output path (`--out` > `SITES_OUT` > `sites.json`); take the platform from `--platform`/`PLATFORM` or else `ask` (default `installer.platform`), and `DATTO_API_KEY`/`DATTO_API_SECRET` from the environment or else `ask` (the secret via `readHidden`, raw mode, no echo; no TTY is an error); `resolveApiUrl` uses a platform answer starting with `http(s)://` as given, else `https://<name>-api.centrastage.net`; `getToken` POSTs a password grant to `/auth/oauth/token` using Datto's public OAuth client; `fetchSites` pages through `GET /api/v2/account/sites` (`max=250`, following `pageDetails.nextPageUrl`); `toConfigSites` skips system sites (`Deleted Devices`), splits names with `splitName` (first spaced dash, colon or semicolon; no delimiter means the name is both short and display name), makes unique case-insensitive ids, applies `scripts/site-names.json` overrides (`loadOverrides`, matched by full Datto name, or by code for delimiter-less names only; unmatched entries are reported), sorts by short name; the result is written as `{ "sites": [...] }` and the absolute path is printed. Output is gitignored.
