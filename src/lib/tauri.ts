import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppConfig,
  DownloadResult,
  InstallPlan,
  InstallRequest,
  InstallResult,
  ResourceUsage,
  StartupContext,
  VerifyResult,
} from "./types";

/**
 * Sets the native window title (and the document title). Ignored outside Tauri.
 *
 * @param title - The new title.
 */
export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    //=-- Not running inside Tauri, or the permission is missing; the document title is enough.
  }
}

/**
 * Grows the window's inner height when the content is taller than the window, keeping the current
 * width and never exceeding the available screen height. It never shrinks the window, so changes
 * to the content do not resize it down. Skipped while maximized. Ignored outside Tauri.
 *
 * @param height - Desired inner height in CSS pixels.
 */
export async function fitWindowHeight(height: number): Promise<void> {
  try {
    const win = getCurrentWindow();
    //=-- A maximized window keeps whatever size the user chose; fitting would un-maximize it.
    if (await win.isMaximized()) return;
    const capped = Math.min(Math.ceil(height), window.screen.availHeight);
    //=-- Grow only: never shrink, so the window does not jump around as content changes.
    //=-- The 1px slack avoids a grow loop from fractional heights now that the root is min-h-screen.
    if (capped <= window.innerHeight + 1) return;
    await win.setSize(new LogicalSize(window.innerWidth, capped));
  } catch {
    //=-- Not running inside Tauri; nothing to resize.
  }
}

/**
 * Closes the window (custom window control). Goes through the close-request handler registered
 * with {@link onCloseRequested}. Ignored outside Tauri.
 */
export async function closeWindow(): Promise<void> {
  try {
    await getCurrentWindow().close();
  } catch (e) {
    console.warn("closeWindow failed:", e);
  }
}

/**
 * Registers a handler that runs whenever the window is asked to close (the close button, Alt+F4,
 * the taskbar). The window stays open until the handler's promise settles, then closes unless
 * `preventClose` was called. Ignored outside Tauri (a no-op unsubscribe is returned).
 *
 * @param handler - Async handler; call `preventClose` to keep the window open.
 * @returns An unsubscribe function.
 */
export async function onCloseRequested(
  handler: (preventClose: () => void) => Promise<void>,
): Promise<() => void> {
  try {
    return await getCurrentWindow().onCloseRequested(async (event) => {
      await handler(() => event.preventDefault());
    });
  } catch (e) {
    console.warn("onCloseRequested failed:", e);
    return () => {};
  }
}

/**
 * Opens a URL in the computer's default browser. Only URLs allowed by the capability in
 * `src-tauri/capabilities/default.json` work inside Tauri; elsewhere (plain browser) it opens a tab.
 *
 * @param url - The address to open.
 */
export async function openExternal(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Samples CPU, RAM and GPU usage for this app (including its subprocesses) and the whole machine.
 *
 * @returns The sample, or `null` when unavailable (outside Tauri, or the call failed).
 */
export async function getResourceUsage(): Promise<ResourceUsage | null> {
  try {
    return await invoke<ResourceUsage>("get_resource_usage");
  } catch {
    return null;
  }
}

/**
 * Asks the OS whether the primary mouse button is physically down right now. Needed because a
 * native window drag swallows the page's `mouseup`.
 *
 * @returns `true`/`false`, or `null` when the query is unavailable (outside Tauri or on error), in
 * which case callers should stop polling and rely on other signals.
 */
export async function isLeftMouseDown(): Promise<boolean | null> {
  try {
    return await invoke<boolean>("is_left_mouse_down");
  } catch {
    return null;
  }
}

/**
 * Minimizes the window (custom window control). Ignored outside Tauri.
 */
export async function minimizeWindow(): Promise<void> {
  try {
    await getCurrentWindow().minimize();
  } catch (e) {
    console.warn("minimizeWindow failed:", e);
  }
}

/**
 * Toggles between maximized and normal size (custom window control). Ignored outside Tauri.
 */
export async function toggleMaximizeWindow(): Promise<void> {
  try {
    await getCurrentWindow().toggleMaximize();
  } catch (e) {
    console.warn("toggleMaximizeWindow failed:", e);
  }
}

/**
 * Restores the window to its normal size, only if it is currently maximized. Ignored outside Tauri.
 */
export async function restoreIfMaximized(): Promise<void> {
  try {
    const win = getCurrentWindow();
    if (await win.isMaximized()) await win.unmaximize();
  } catch (e) {
    console.warn("restoreIfMaximized failed:", e);
  }
}

/**
 * Reports the window's maximized state now and whenever it changes (resize events).
 * Ignored outside Tauri.
 *
 * @param onChange - Called with the current maximized state.
 * @returns An unsubscribe function.
 */
export async function watchMaximized(onChange: (maximized: boolean) => void): Promise<() => void> {
  try {
    const win = getCurrentWindow();
    const update = async () => onChange(await win.isMaximized());
    await update();
    return await win.onResized(() => void update());
  } catch (e) {
    console.warn("watchMaximized failed:", e);
    return () => {};
  }
}

/**
 * Reports whether the window is focused now and whenever that changes. Combines the native
 * window's focus events with the document's own focus/blur events, so a focus that lands while
 * the window is still starting up is not missed. Works (DOM events only) outside Tauri.
 *
 * @param onChange - Called with the current focused state.
 * @returns An unsubscribe function.
 */
export async function watchFocused(onChange: (focused: boolean) => void): Promise<() => void> {
  let sawEvent = false;
  const emit = (focused: boolean) => {
    sawEvent = true;
    onChange(focused);
  };
  const on = () => emit(true);
  const off = () => emit(false);
  window.addEventListener("focus", on);
  window.addEventListener("blur", off);
  let unlisten: () => void = () => {};

  try {
    const win = getCurrentWindow();
    //=-- Subscribe first, then ask, so a change during the query is not lost.
    unlisten = await win.onFocusChanged(({ payload }) => emit(payload));
    const initial = (await win.isFocused()) || document.hasFocus();
    if (!sawEvent) onChange(initial);
  } catch {
    if (!sawEvent) onChange(document.hasFocus());
  }

  return () => {
    window.removeEventListener("focus", on);
    window.removeEventListener("blur", off);
    unlisten();
  };
}

/**
 * Gets the app version as built into the binary (from Cargo.toml), not from the editable config.
 *
 * @returns The version string, e.g. "1.0.0".
 */
export function getAppVersion(): Promise<string> {
  return getVersion();
}

/**
 * Gets the resolved startup context (mode, config source, overrides, log path).
 *
 * @returns The startup context from the backend.
 */
export function getStartupContext(): Promise<StartupContext> {
  return invoke<StartupContext>("get_startup_context");
}

/**
 * Loads and validates the JSON config from a local path or URL.
 *
 * @param configSource - Local file path or http(s) URL.
 * @returns The validated config.
 */
export function loadConfig(configSource: string): Promise<AppConfig> {
  return invoke<AppConfig>("load_config", { configSource });
}

/**
 * Downloads the installer to disk.
 *
 * @param url - Installer download URL.
 * @param savePath - Destination file path.
 * @returns Size and timing of the download.
 */
export function downloadInstaller(url: string, savePath: string): Promise<DownloadResult> {
  return invoke<DownloadResult>("download_installer", { url, savePath });
}

/**
 * Verifies a downloaded installer: SHA-256, optional expected-hash check, and Authenticode signature.
 *
 * @param savePath - Path of the downloaded installer.
 * @param expectedSha256 - Configured expected hash, if any.
 * @returns Hash, signature and pass/fail details.
 */
export function verifyInstaller(savePath: string, expectedSha256?: string): Promise<VerifyResult> {
  return invoke<VerifyResult>("verify_installer", { savePath, expectedSha256 });
}

/**
 * Reports whether an installer file already exists at the given path.
 *
 * @param savePath - Path to check.
 * @returns `true` if a regular file exists there.
 */
export function installerExists(savePath: string): Promise<boolean> {
  return invoke<boolean>("installer_exists", { savePath });
}

/**
 * Deletes a leftover installer file.
 *
 * @param savePath - Path of the installer to delete.
 */
export function deleteInstaller(savePath: string): Promise<void> {
  return invoke<void>("delete_installer", { savePath });
}

/**
 * Runs a previously downloaded installer.
 *
 * @param savePath - Path of the installer executable.
 * @param args - Command-line arguments for the installer.
 * @param successCodes - Exit codes treated as success (backend default: 0 and 3010).
 * @returns The process result.
 */
export function runInstaller(
  savePath: string,
  args: string[],
  successCodes?: number[],
): Promise<InstallResult> {
  return invoke<InstallResult>("run_installer", { savePath, args, successCodes });
}

/**
 * Builds and validates the install plan (download URL, save path, args) before any download.
 *
 * @param request - The selected site.
 * @returns The resolved plan.
 */
export function buildInstallPlan(request: InstallRequest): Promise<InstallPlan> {
  return invoke<InstallPlan>("build_install_plan", { request });
}

/**
 * High-level install: plan, download, verify (a configured-hash mismatch aborts), and run in one
 * backend call. The UI does not use it (the store drives the steps itself so it can show
 * confirmations); it mirrors the backend `install_agent` command.
 *
 * @param request - The selected site.
 * @returns The installer result.
 */
export function installAgent(request: InstallRequest): Promise<InstallResult> {
  return invoke<InstallResult>("install_agent", { request });
}
