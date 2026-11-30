import logo from "../../resources/logo.webp";
import { useInstaller } from "../state/installerStore";
import EffectsToggle from "./EffectsToggle";
import WindowControls from "./WindowControls";

/**
 * Page header: logo, title and subtitle from the config, the app version badge, and the
 * window controls. It is a drag region so it can move the window. `AppShell` pins it in a
 * sticky bar so it stays visible while the page scrolls.
 *
 * @param props.fullWidth - Drop the max-width cap (used while maximized) so the header spans the window.
 * @param props.maximized - Whether the window is maximized (drives the maximize/restore control).
 * @param props.fxEnabled - Whether the cursor effects are on (drives the effects toggle).
 * @param props.onToggleFx - Toggles the cursor effects.
 * @returns The header element.
 */
export default function Header({
  fullWidth,
  maximized,
  fxEnabled,
  onToggleFx,
}: {
  fullWidth: boolean;
  maximized: boolean;
  fxEnabled: boolean;
  onToggleFx: () => void;
}) {
  const { config, appVersion } = useInstaller();
  const title = config?.app?.title ?? "Datt-Oh!";
  const subtitle = config?.app?.subtitle;

  return (
    <header
      data-tauri-drag-region
      className={`mx-auto flex w-full items-center justify-between ${fullWidth ? "" : "max-w-6xl"}`}
    >
      {/*=-- Not pointer-events-none: the cursor effect needs these to receive hover. Each one is a drag
          region itself instead, because Tauri only starts a window drag from an element carrying the attribute. */}
      <div data-tauri-drag-region className="flex items-center gap-3 select-none">
        <img
          data-tauri-drag-region
          draggable={false}
          src={logo}
          alt="datt-oh logo"
          className="h-11 w-11 rounded-full shadow-lg shadow-primary/30"
        />
        <div data-tauri-drag-region>
          <h1 data-tauri-drag-region className="text-xl font-bold tracking-tight">{title}</h1>
          {subtitle && (
            <p data-tauri-drag-region className="text-xs text-base-content/60">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-4">
        {appVersion && (
          <span data-tauri-drag-region className="badge badge-outline badge-sm h-[1.4rem] px-2.5 text-[0.8rem] brightness-115 border-primary/40 text-primary select-none">
            v{appVersion}
          </span>
        )}
        <div className="flex items-center gap-2.5">
          <EffectsToggle enabled={fxEnabled} onToggle={onToggleFx} />
          <span aria-hidden="true" className="h-5 w-px bg-linear-to-b from-transparent via-base-content/30 to-transparent" />
          <WindowControls maximized={maximized} />
        </div>
      </div>
    </header>
  );
}
