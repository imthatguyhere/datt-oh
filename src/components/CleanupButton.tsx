import { useInstaller } from "../state/installerStore";

/**
 * Small paint-brush icon button that offers to delete the leftover installer file (after a confirmation
 * dialog). Disabled while loading, working, or while a dialog is open.
 *
 * @returns The button.
 */
export default function CleanupButton() {
  const { phase, cleanup } = useInstaller();

  const disabled =
    phase === "loading" ||
    phase === "confirming" ||
    phase === "downloading" ||
    phase === "verifying" ||
    phase === "running";

  return (
    <button
      type="button"
      aria-label="Cleanup Old Install Files"
      title="Cleanup Old Install Files"
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : undefined}
      onClick={disabled ? undefined : () => void cleanup()}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-[oklch(66%_0.22_20)] bg-error text-base-100 shadow-[0_0_10px_color-mix(in_oklab,var(--color-error)_75%,transparent),0_0_24px_color-mix(in_oklab,var(--color-error)_40%,transparent)] transition-[filter,background-color,color,box-shadow] not-aria-disabled:hover:brightness-110 not-aria-disabled:hover:shadow-[0_0_14px_color-mix(in_oklab,var(--color-error)_90%,transparent),0_0_32px_color-mix(in_oklab,var(--color-error)_55%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error aria-disabled:cursor-not-allowed aria-disabled:border-base-content/10 aria-disabled:bg-base-300/70 aria-disabled:text-base-content/40 aria-disabled:shadow-none"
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
        {/*=-- Wide paint brush, bristles down: handle, wide ferrule, and a filled bristle head. */}
        <rect x="10.25" y="2.5" width="3.5" height="5" rx="1.2" />
        <rect x="6.5" y="7.5" width="11" height="3.5" rx="1" />
        <path d="M7 11l-.7 7.4c-.1 1.2.8 2.1 2 2.1h7.4c1.2 0 2.1-.9 2-2.1L17 11z" fill="currentColor" />
      </svg>
    </button>
  );
}
