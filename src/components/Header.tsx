import logo from "../../resources/logo.webp";
import { useInstaller } from "../state/installerStore";
import EffectsToggle, { type FxMode } from "./EffectsToggle";
import FireworksToggle, { type ShowMode } from "./FireworksToggle";
import WindowControls from "./WindowControls";

/**
 * Page header: logo, title and subtitle from the config, the app version badge, and the
 * window controls. It is a drag region so it can move the window. `AppShell` pins it in a
 * sticky bar so it stays visible while the page scrolls.
 *
 * @param props.fullWidth - Drop the max-width cap (used while maximized) so the header spans the window.
 * @param props.maximized - Whether the window is maximized (drives the maximize/restore control).
 * @param props.fxMode - The cursor-effects mode (drives the effects toggle).
 * @param props.onCycleFx - Advances the cursor-effects mode.
 * @param props.showMode - The fireworks-show mode (drives the fireworks toggle).
 * @param props.onCycleShow - Advances the fireworks-show mode.
 * @param props.onLogoClick - Called on each click of the logo (`AppShell` counts them to trigger the fireworks).
 * @returns The header element.
 */
export default function Header({
  fullWidth,
  maximized,
  fxMode,
  onCycleFx,
  showMode,
  onCycleShow,
  onLogoClick,
}: {
  fullWidth: boolean;
  maximized: boolean;
  fxMode: FxMode;
  onCycleFx: () => void;
  showMode: ShowMode;
  onCycleShow: () => void;
  onLogoClick: () => void;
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
        {/*=-- Deliberately not a drag region: Tauri's native drag swallows the click, and the logo counts clicks. */}
        <img
          draggable={false}
          src={logo}
          alt="datt-oh logo"
          onClick={onLogoClick}
          className="h-11 w-11 cursor-pointer rounded-full shadow-lg shadow-primary/30"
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
          <FireworksToggle mode={showMode} onCycle={onCycleShow} />
          <EffectsToggle mode={fxMode} onCycle={onCycleFx} />
          <span aria-hidden="true" className="h-5 w-px bg-linear-to-b from-transparent via-base-content/30 to-transparent" />
          <WindowControls maximized={maximized} />
        </div>
      </div>
    </header>
  );
}
