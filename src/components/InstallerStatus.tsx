import { useInstaller } from "../state/installerStore";

/**
 * Human-readable label for each install phase.
 */
const phaseLabel: Record<string, string> = {
  loading: "Loading config",
  ready: "Ready",
  confirming: "Waiting for confirmation",
  downloading: "Downloading installer",
  verifying: "Verifying installer",
  running: "Running installer",
  complete: "Complete",
  failed: "Failed",
};

/**
 * Glow-style tone class (see `.fx-glow` in styles.css) for each install phase. Work in progress
 * pulses so the badge reads as "live".
 */
const phaseBadge: Record<string, string> = {
  loading: "fx-info",
  ready: "fx-success",
  confirming: "fx-info",
  downloading: "fx-warning fx-pulse",
  verifying: "fx-warning fx-pulse",
  running: "fx-warning fx-pulse",
  complete: "fx-success",
  failed: "fx-error",
};

/**
 * Status card: current phase badge ("Select a Site" while ready with no site chosen), plus the installer URL, save path and exit code once known.
 *
 * @returns The status card.
 */
export default function InstallerStatus() {
  const { phase, plan, result, selectedSite } = useInstaller();

  //=-- While ready with the dropdown on its placeholder, prompt for a site instead of saying "Ready".
  const needsSite = phase === "ready" && !selectedSite;

  //=-- The header's bottom margin only belongs when detail rows follow; otherwise it throws the title/badge off-centre.
  const hasDetails = Boolean(plan || result);

  return (
    <section className="glow-panel card rounded-box p-5">
      <div className={`flex items-center justify-between ${hasDetails ? "mb-3" : ""}`}>
        <h2 className="text-lg font-semibold select-none">Status</h2>
        <span className={`badge fx-glow font-bold select-none ${needsSite ? "fx-info" : (phaseBadge[phase] ?? "fx-off")}`}>
          {needsSite ? "Select a Site" : (phaseLabel[phase] ?? phase)}
        </span>
      </div>

      {hasDetails && (
      <div className="space-y-1 text-sm">
        {plan && (
          <>
            <div className="flex justify-between gap-2">
              <span className="text-base-content/60">Installer URL</span>
              <span className="truncate text-right">{plan.installerUrl}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-base-content/60">Save path</span>
              <span className="truncate text-right font-mono">{plan.savePath}</span>
            </div>
          </>
        )}

        {result && (
          <div className="mt-2 flex justify-between gap-2">
            <span className="text-base-content/60">Exit code</span>
            <code className="font-mono">{result.exitCode ?? "n/a"}</code>
          </div>
        )}
      </div>
      )}
    </section>
  );
}
