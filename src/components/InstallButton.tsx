import { useInstaller } from "../state/installerStore";

/**
 * Primary action button that starts the install; disabled while busy, after completion, or
 * when no site is selected.
 *
 * @returns The install button.
 */
export default function InstallButton() {
  const { phase, selectedSite, install } = useInstaller();

  const busy = phase === "downloading" || phase === "verifying" || phase === "running";
  const disabled = busy || phase === "confirming" || phase === "loading" || phase === "complete" || !selectedSite;

  return (
    <button
      type="button"
      className="btn btn-primary btn-lg gap-2 shadow-lg shadow-primary/30 aria-disabled:cursor-not-allowed aria-disabled:border-base-content/30 aria-disabled:bg-base-300 aria-disabled:shadow-none aria-disabled:text-[color-mix(in_srgb,currentColor,black_30%)] aria-disabled:active:translate-y-0 aria-disabled:active:scale-100"
      onClick={disabled ? undefined : install}
      aria-disabled={disabled}
      //=-- daisyUI sets pointer-events:none on .btn[aria-disabled=true]; inline style overrides it so the button still receives hover (cursor effect) and is not a drag region.
      style={{ pointerEvents: "auto" }}
      tabIndex={disabled ? -1 : undefined}
    >
      {busy && <span className="loading loading-spinner loading-sm" />}
      {busy ? "Installing..." : phase === "complete" ? "Install Complete" : "Install Agent"}
    </button>
  );
}
