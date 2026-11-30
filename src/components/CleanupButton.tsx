import { useInstaller } from "../state/installerStore";

/**
 * Small broom icon button that offers to delete the leftover installer file (after a confirmation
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
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-error text-error-content shadow-md shadow-error/40 transition-[filter,background-color,color,box-shadow] not-aria-disabled:hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error aria-disabled:cursor-not-allowed aria-disabled:bg-base-300/70 aria-disabled:text-base-content/40 aria-disabled:shadow-none"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/*=-- Broom: angled handle, ferrule, and bristles. */}
        <path d="M19.5 3.5l-6.6 6.6" />
        <path d="M14.2 8.8l1 1" />
        <path d="M12.9 10.1c-1.4-1.4-3.7-1.4-5.1 0L4 14.4c-.5.5-.6 1.3-.2 1.9l3.9 4c.6.4 1.4.3 1.9-.2l4.3-3.8c1.4-1.4 1.4-3.7 0-5.1z" />
        <path d="M8.5 13.5l3 3M6 16.5l2.5 2.5" />
      </svg>
    </button>
  );
}
