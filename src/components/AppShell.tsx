import { useCallback, useEffect, useRef, useState } from "react";
import Header from "./Header";
import SiteSelect from "./SiteSelect";
import InstallerStatus from "./InstallerStatus";
import InstallButton from "./InstallButton";
import LogPanel from "./LogPanel";
import ErrorPanel from "./ErrorPanel";
import CleanupButton from "./CleanupButton";
import ConfirmDialog from "./ConfirmDialog";
import CursorFx from "./CursorFx";
import FireworksShow from "./FireworksShow";
import ResourceBadges from "./ResourceBadges";
import TooltipLayer from "./TooltipLayer";
import type { FxMode } from "./EffectsToggle";
import type { ShowMode } from "./FireworksToggle";
import { useInstaller } from "../state/installerStore";
import {
  fitWindowHeight,
  openExternal,
  restoreIfMaximized,
  toggleMaximizeWindow,
  watchFocused,
  watchMaximized,
} from "../lib/tauri";

/** The project page the footer credit links to (also the only URL the opener capability allows). */
const PROJECT_URL = "https://github.com/imthatguyhere/datt-oh";

/** Minimum time (ms, counted from page load) the loading spinner stays up, so it never just flashes. */
const MIN_SPLASH_MS = 1500;

/** Logo clicks needed to trigger the fireworks easter egg... */
const LOGO_CLICKS_NEEDED = 10;
/** ...within this many milliseconds. */
const LOGO_CLICK_WINDOW_MS = 5000;

/** localStorage key remembering the cursor-effects mode (`full`, `cursor` or `off`). */
const FX_STORAGE_KEY = "datt-oh.cursorFx";

/**
 * Reads the saved cursor-effects mode. Anything unrecognised (including the older `"on"`) is `full`.
 *
 * @returns The saved mode, defaulting to `full`.
 */
function readFxPref(): FxMode {
  try {
    const saved = localStorage.getItem(FX_STORAGE_KEY);
    return saved === "off" || saved === "cursor" ? saved : "full";
  } catch {
    return "full";
  }
}

/** localStorage key remembering the fireworks-show mode (`full`, `lite` or `off`). */
const SHOW_STORAGE_KEY = "datt-oh.showMode";

/**
 * Reads the saved fireworks-show mode. Anything unrecognised (or nothing saved) is `lite`.
 *
 * @returns The saved mode, defaulting to `lite`.
 */
function readShowPref(): ShowMode {
  try {
    const saved = localStorage.getItem(SHOW_STORAGE_KEY);
    return saved === "full" || saved === "off" ? saved : "lite";
  } catch {
    return "lite";
  }
}

/**
 * Top-level layout: header, site/status column, log panel, action row, and footer.
 *
 * Also owns the native-window behaviour: it grows the window if the content outgrows it (never shrinks),
 * blocks drag-to-unmaximize while maximized, and handles the F11 / Esc shortcuts. It also mounts the
 * overlays (confirm dialog, tooltips, fireworks show, cursor effects, active-window border), persists the
 * cursor-effects and fireworks modes, and holds the loading screen up for at least {@link MIN_SPLASH_MS}.
 *
 * The Site + Status column sets the row height; the log panel is absolutely positioned
 * in its cell (large screens) so it stretches to exactly that height.
 *
 * The root fills the window height and the footer uses `mt-auto`, so it stays at the bottom.
 *
 * @returns The page layout.
 */
export default function AppShell() {
  const { phase } = useInstaller();
  const rootRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [focused, setFocused] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [fxMode, setFxMode] = useState<FxMode>(readFxPref);
  //=-- True once the spinner has been up for MIN_SPLASH_MS since the page loaded.
  const [splashDone, setSplashDone] = useState(() => performance.now() >= MIN_SPLASH_MS);

  //=-- The running fireworks show (null when idle). A new `id` remounts the overlay, restarting the show.
  const [show, setShow] = useState<{ id: number; banner: string; mode: ShowMode } | null>(null);
  const [showMode, setShowMode] = useState<ShowMode>(readShowPref);
  //=-- Latest mode, so `startShow` stays stable and always reads the current choice.
  const showModeRef = useRef(showMode);
  showModeRef.current = showMode;
  const showSeq = useRef(0);
  const logoClicks = useRef<number[]>([]);
  const prevPhase = useRef(phase);

  /**
   * Starts (or restarts) the fireworks show. Skipped when the OS asks for reduced motion.
   *
   * @param banner - Text for the glitch banner.
   */
  const startShow = useCallback((banner: string) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    showSeq.current += 1;
    setShow({ id: showSeq.current, banner, mode: showModeRef.current });
  }, []);

  /**
   * Advances the fireworks show mode (full, then lite, then text and smiley only) and remembers it.
   */
  const cycleShow = () => {
    const next: ShowMode = showMode === "full" ? "lite" : showMode === "lite" ? "off" : "full";
    setShowMode(next);
    try {
      localStorage.setItem(SHOW_STORAGE_KEY, next);
    } catch {
      //=-- Storage unavailable; the choice just will not persist.
    }
  };

  //=-- Fireworks when an install finishes successfully.
  useEffect(() => {
    if (prevPhase.current !== "complete" && phase === "complete") startShow("Install Complete");
    prevPhase.current = phase;
  }, [phase, startShow]);

  /**
   * Counts logo clicks and starts the show after {@link LOGO_CLICKS_NEEDED} within {@link LOGO_CLICK_WINDOW_MS}.
   */
  const onLogoClick = useCallback(() => {
    const now = performance.now();
    const recent = logoClicks.current.filter((t) => now - t < LOGO_CLICK_WINDOW_MS);
    recent.push(now);
    if (recent.length >= LOGO_CLICKS_NEEDED) {
      logoClicks.current = [];
      startShow("You Click Fast!");
    } else {
      logoClicks.current = recent;
    }
  }, [startShow]);

  useEffect(() => {
    if (splashDone) return;
    const id = window.setTimeout(() => setSplashDone(true), Math.max(0, MIN_SPLASH_MS - performance.now()));
    return () => window.clearTimeout(id);
  }, [splashDone]);

  /**
   * Advances the cursor effects (full, then cursor only, then off) and remembers the choice for the next launch.
   */
  const cycleFx = () => {
    const next: FxMode = fxMode === "full" ? "cursor" : fxMode === "cursor" ? "off" : "full";
    setFxMode(next);
    try {
      localStorage.setItem(FX_STORAGE_KEY, next);
    } catch {
      //=-- Storage unavailable; the choice just will not persist.
    }
  };

  //=-- The themed cursor (see styles.css) is applied by a class on <html> in both "full" and "cursor" modes.
  useEffect(() => {
    document.documentElement.classList.toggle("fx-cursor", fxMode !== "off");
    return () => document.documentElement.classList.remove("fx-cursor");
  }, [fxMode]);

  //=-- Track window focus to draw the active-window border.
  useEffect(() => {
    let cancelled = false;
    let unwatch: () => void = () => {};
    void watchFocused(setFocused).then((un) => {
      if (cancelled) un();
      else unwatch = un;
    });
    return () => {
      cancelled = true;
      unwatch();
    };
  }, []);

  //=-- Give the sticky header bar a background only once content scrolls under it; at rest it is
  //=-- transparent so it does not draw a hard edge across the page gradient.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  //=-- Keep the native window exactly as tall as the content (re-fits as the log grows or text wraps).
  //=-- The root is min-h-screen so the footer sticks to the bottom; that is safe because fitting only grows.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => void fitWindowHeight(el.getBoundingClientRect().height);
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, []);

  //=-- While maximized, dragging a background area must not un-maximize the window (Windows does
  //=-- that for native drags). Tauri starts the drag from a `document` mousedown listener, so a
  //=-- capture listener on `window` can stop it first. Double-click still toggles maximize.
  useEffect(() => {
    let maximized = false;
    let cancelled = false;
    let unwatch: () => void = () => {};

    void watchMaximized((m) => {
      maximized = m;
      setIsMaximized(m);
    }).then((un) => {
      if (cancelled) un();
      else unwatch = un;
    });

    /**
     * Stops drag-region mouse-downs while maximized (so Windows cannot un-maximize the
     * window by dragging) and turns a double-click into a maximize toggle.
     *
     * @param e - The captured mouse event.
     */
    const onMouseDown = (e: MouseEvent) => {
      if (!maximized || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target?.hasAttribute?.("data-tauri-drag-region")) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.detail === 2) void toggleMaximizeWindow();
    };
    window.addEventListener("mousedown", onMouseDown, true);

    return () => {
      cancelled = true;
      unwatch();
      window.removeEventListener("mousedown", onMouseDown, true);
    };
  }, []);

  //=-- Keyboard shortcuts: F11 toggles maximize; Esc restores, but only while maximized.
  useEffect(() => {
    /**
     * F11 toggles maximize; Esc restores a maximized window. Repeats and events already consumed
     * (`defaultPrevented`, e.g. Esc closing the site dropdown, a dialog, or the fireworks show) are ignored.
     *
     * @param e - The keyboard event.
     */
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
      if (e.key === "F11") {
        e.preventDefault();
        void toggleMaximizeWindow();
      } else if (e.key === "Escape") {
        //=-- The site dropdown calls preventDefault when Esc closes its list, so we return above.
        void restoreIfMaximized();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div ref={rootRef} data-tauri-drag-region className="flex min-h-screen flex-col px-4 pb-6 sm:px-8">
      {/*=-- Sticky full-width bar: the header (and window controls) stay on top while the page scrolls. */}
      <div
        data-tauri-drag-region
        className={`sticky top-0 z-40 -mx-4 mb-3 px-4 pb-3 pt-6 transition-[background-color,box-shadow] duration-200 sm:-mx-8 sm:px-8 ${
          scrolled ? "bg-base-100/95 shadow-lg shadow-black/40 backdrop-blur-md" : "bg-transparent"
        }`}
      >
        <Header fullWidth={isMaximized} maximized={isMaximized} fxMode={fxMode} onCycleFx={cycleFx} showMode={showMode} onCycleShow={cycleShow} onLogoClick={onLogoClick} />
      </div>

      {phase === "loading" || !splashDone ? (
        <div className="flex flex-col items-center justify-center gap-4 py-24 text-base-content/70">
          <span className="loading loading-spinner loading-lg text-primary" />
          <p>Loading configuration...</p>
        </div>
      ) : (
        <>
          <ErrorPanel />

          <main data-tauri-drag-region className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <SiteSelect />
              <InstallerStatus />
            </div>
            <div className="relative">
              <div className="lg:absolute lg:inset-0">
                <LogPanel />
              </div>
            </div>
          </main>

          <div
            data-tauri-drag-region
            className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 pt-4 pb-4"
          >
            <div className="text-sm text-base-content/60 select-none">
              {phase === "ready" && "Select a site, then install."}
              {phase === "complete" && "Installation complete."}
              {phase === "failed" && "Review the error and log."}
              {(phase === "downloading" || phase === "verifying" || phase === "running") && "Please wait..."}
            </div>
            <InstallButton />
          </div>
        </>
      )}

      {/*=-- Held back with the splash so a dialog (e.g. the leftover-installer prompt) never appears over the spinner. */}
      {splashDone && <ConfirmDialog />}

      <TooltipLayer />

      {show && <FireworksShow key={show.id} banner={show.banner} mode={show.mode} onDone={() => setShow(null)} />}

      {fxMode !== "off" && <CursorFx focused={focused} canDrag={!isMaximized} reticle={fxMode === "full"} />}

      {/*=-- Subtle blurple frame while the window is focused (the window is frameless). Windows 11 rounds
          the corners of undecorated windows (8px), so the frame is rounded to match unless maximized. */}
      <div
        aria-hidden="true"
        style={isMaximized ? { inset: 1 } : undefined}
        className={`pointer-events-none fixed inset-0 z-60 border border-primary/50 shadow-[inset_0_0_10px_rgba(124,58,237,0.15)] transition-opacity duration-150 ${
          isMaximized ? "" : "rounded-lg"
        } ${focused ? "opacity-100" : "opacity-0"}`}
      />

      <footer
        data-tauri-drag-region
        className="mx-auto mt-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-base-300 pt-3 text-xs text-base-content/50"
      >
        {/*=-- Left: the cleanup button, then the credit. Right: the usage badges. */}
        <div className="flex min-w-0 items-center gap-3">
          <CleanupButton />
          <span aria-hidden="true" className="h-5 w-px bg-linear-to-b from-transparent via-base-content/30 to-transparent" />
          {/*=-- Not a drag region, so the credit text can be selected without dragging the window. */}
          <a
            href={PROJECT_URL}
            data-tip="Open the project on GitHub"
            onClick={(e) => {
              e.preventDefault();
              void openExternal(PROJECT_URL);
            }}
            className="transition-colors hover:text-accent hover:underline"
          >
            By: Tyler Morrison (aka Imthatguyhere | ITGH)
          </a>
        </div>
        <ResourceBadges active={focused} />
      </footer>
    </div>
  );
}
