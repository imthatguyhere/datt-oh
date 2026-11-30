/**
 * Header button that turns the cursor effects on or off. On it is a glowing purple button with the fireworks
 * burst punched out in the page background colour; off it is greyed out with a diagonal slice through the icon.
 *
 * @param props.enabled - Whether the effects are currently on.
 * @param props.onToggle - Called when the button is clicked.
 * @returns The button.
 */
export default function EffectsToggle({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  const label = enabled ? "Cursor effects: on (click to turn off)" : "Cursor effects: off (click to turn on)";

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={enabled}
      title={label}
      onClick={onToggle}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-md border transition-[filter,background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        enabled
          ? "border-[oklch(61%_0.23_293)] bg-primary text-base-100 shadow-[0_0_10px_color-mix(in_oklab,var(--color-primary)_75%,transparent),0_0_24px_color-mix(in_oklab,var(--color-primary)_40%,transparent)] hover:brightness-110 hover:shadow-[0_0_14px_color-mix(in_oklab,var(--color-primary)_90%,transparent),0_0_32px_color-mix(in_oklab,var(--color-primary)_55%,transparent)]"
          : "border-base-content/10 bg-base-300/70 text-base-content/40 hover:bg-base-300 hover:text-base-content/60"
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
        {!enabled && (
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
