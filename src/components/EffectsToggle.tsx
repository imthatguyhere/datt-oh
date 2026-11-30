/**
 * How much of the cursor styling is on: `full` (themed cursor plus the trailing, targeting reticle),
 * `cursor` (themed cursor only) or `off` (the normal Windows cursor).
 */
export type FxMode = "full" | "cursor" | "off";

/** Tooltip and accessible text for each mode. */
const MODE_TEXT: Record<FxMode, { tip: string; label: string }> = {
  full: { tip: "Cursor Effects: Full", label: "Cursor effects: full (click for cursor only)" },
  cursor: { tip: "Cursor Effects: Cursor Only", label: "Cursor effects: cursor only (click to turn off)" },
  off: { tip: "Cursor Effects: Off", label: "Cursor effects: off (click for full)" },
};

/**
 * Header button that cycles the cursor effects: full, cursor only, then off. Full is the glowing
 * purple button with the fireworks burst punched out in the page background colour; cursor only is
 * the same button in a muted, greyed purple; off is flat grey with a diagonal slice through the icon.
 *
 * @param props.mode - The current mode.
 * @param props.onCycle - Called when the button is clicked (the parent advances the mode).
 * @returns The button.
 */
export default function EffectsToggle({ mode, onCycle }: { mode: FxMode; onCycle: () => void }) {
  const { tip, label } = MODE_TEXT[mode];
  const off = mode === "off";

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={mode === "full" ? true : mode === "cursor" ? "mixed" : false}
      data-tip={tip}
      onClick={onCycle}
      className={`fx-glow inline-flex size-7 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        mode === "full" ? "fx-primary" : mode === "cursor" ? "fx-primary fx-dim" : "fx-off"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/*=-- Fireworks burst: eight rays around a centre point, with sparks at the tips. */}
        <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
        <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
        {off && (
          <>
            {/*=-- The slice: a wide gap line in the button colour, then the visible stroke on top. */}
            <path d="M4 20L20 4" stroke="var(--color-base-300)" strokeWidth="5" />
            <path d="M4 20L20 4" strokeWidth="2" />
          </>
        )}
      </svg>
    </button>
  );
}
