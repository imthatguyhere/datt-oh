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
  //=-- Say what is actually happening, not just "Installing".
  const busyLabel = phase === "downloading" ? "Downloading..." : phase === "verifying" ? "Verifying..." : "Installing...";
  const disabled = busy || phase === "confirming" || phase === "loading" || phase === "complete" || !selectedSite;

  //=-- Tone follows the state: cyan and pulsing while working, green once done, purple otherwise
  //=-- (it greys out by itself while disabled, e.g. before a site is chosen).
  const tone = busy ? "fx-accent fx-keep fx-pulse" : phase === "complete" ? "fx-success fx-keep" : "fx-primary";

  return (
    <button
      type="button"
      className={`btn btn-lg gap-2 fx-glow ${tone} aria-disabled:cursor-not-allowed aria-disabled:active:translate-y-0 aria-disabled:active:scale-100`}
      onClick={disabled ? undefined : install}
      aria-disabled={disabled}
      //=-- daisyUI sets pointer-events:none on .btn[aria-disabled=true]; inline style overrides it so the button still receives hover (cursor effect) and is not a drag region.
      style={{ pointerEvents: "auto" }}
      tabIndex={disabled ? -1 : undefined}
    >
      {busy && <span className="loading loading-spinner loading-sm" />}
      {busy ? busyLabel : phase === "complete" ? "Install Complete" : "Install Agent"}
    </button>
  );
}
