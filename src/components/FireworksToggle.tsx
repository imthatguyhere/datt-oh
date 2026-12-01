/**
 * How much of the fireworks show plays: `full` (everything), `lite` (no bottom fountains or side
 * tubes, and fewer fireworks) or `off` (only the banner text and the final smiley firework).
 */
export type ShowMode = "full" | "lite" | "off";

/** Tooltip and accessible text for each mode. */
const MODE_TEXT: Record<ShowMode, { tip: string; label: string }> = {
  full: { tip: "Fireworks Show: Full", label: "Fireworks show: full (click for lite)" },
  lite: { tip: "Fireworks Show: Lite", label: "Fireworks show: lite (click for text and smiley only)" },
  off: { tip: "Fireworks Show: Text + Smiley Only", label: "Fireworks show: text and smiley only (click for full)" },
};

/**
 * Header button that cycles the fireworks show: full, lite, then off. It is styled like the cursor
 * effects button: glowing purple when full, muted and greyed when lite, flat grey with a diagonal
 * slice through the burst icon when off.
 *
 * @param props.mode - The current mode.
 * @param props.onCycle - Called when the button is clicked (the parent advances the mode).
 * @returns The button.
 */
export default function FireworksToggle({ mode, onCycle }: { mode: ShowMode; onCycle: () => void }) {
  const { tip, label } = MODE_TEXT[mode];
  const off = mode === "off";

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={mode === "full" ? true : mode === "lite" ? "mixed" : false}
      data-tip={tip}
      onClick={onCycle}
      className={`fx-glow inline-flex size-7 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        mode === "full" ? "fx-primary" : mode === "lite" ? "fx-primary fx-dim" : "fx-off"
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
        {/*=-- Fireworks burst: eight rays around a centre point. */}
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
