import { useEffect, useState } from "react";
import { getResourceUsage } from "../lib/tauri";
import { formatBytes, formatPercent } from "../lib/format";
import type { ResourceUsage } from "../lib/types";

/** How often (ms) usage is sampled while the window is focused. */
const POLL_MS = 2000;

/** Shared look of the three badges, matching the header's version badge. */
const BADGE =
  "badge badge-outline badge-sm h-[1.4rem] px-2.5 pt-[1.5px] text-[0.8rem] font-mono font-semibold whitespace-nowrap brightness-115 select-none";

/**
 * Text that keeps its width as the numbers change. With the mono font every character is the same
 * width, and the minimum width (in characters) fits the longest plausible reading, so the badge
 * never resizes and nothing around it shifts.
 *
 * @param props.chars - Minimum width in characters.
 * @param props.children - The reading.
 * @returns The fixed-width text.
 */
function Fixed({ chars, children }: { chars: number; children: string }) {
  return (
    <span className="inline-block text-center" style={{ minWidth: `${chars}ch` }}>
      {children}
    </span>
  );
}

/** Shown in place of a reading that is not available (no GPU counters, or not running in Tauri). */
const NONE = "–";

/**
 * Footer badges showing CPU (green), RAM (cyan) and GPU (magenta) usage as "this app | whole
 * machine". "This app" counts the main process and every process it started (such as WebView2).
 * Hovering a badge explains its two numbers. Sampling pauses while the window is not focused.
 *
 * @param props.active - Whether to sample (pass the window's focus state).
 * @returns The badge group.
 */
export default function ResourceBadges({ active }: { active: boolean }) {
  const [usage, setUsage] = useState<ResourceUsage | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let busy = false;

    /**
     * Takes one sample, skipping the tick if the previous one has not returned yet.
     */
    const tick = async () => {
      if (busy) return;
      busy = true;
      const next = await getResourceUsage();
      busy = false;
      if (!cancelled && next) setUsage(next);
    };

    void tick();
    const id = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [active]);

  const cpu = usage ? `${formatPercent(usage.cpuApp)} % | ${formatPercent(usage.cpuTotal)} %` : `${NONE} % | ${NONE} %`;
  const ram = usage ? `${formatBytes(usage.ramApp)} | ${formatBytes(usage.ramTotal, 1)} / ${formatBytes(usage.ramCapacity, 1)}` : `${NONE} B | ${NONE} B / ${NONE} B`;
  const gpu =
    usage && usage.gpuApp !== null && usage.gpuTotal !== null
      ? `${formatPercent(usage.gpuApp)} % | ${formatPercent(usage.gpuTotal)} %`
      : `${NONE} % | ${NONE} %`;

  return (
    <div data-tauri-drag-region className="flex items-center gap-2">
      <span data-tip="CPU Usage | Total" className={`${BADGE} border-success/40 text-success`}>
        <Fixed chars={13}>{cpu}</Fixed>
      </span>
      <span data-tip="RAM Usage | Total Used / Total Installed" className={`${BADGE} border-accent/40 text-accent`}>
        <Fixed chars={26}>{ram}</Fixed>
      </span>
      <span
        data-tip="GPU Usage | Total"
        className={`${BADGE} border-[oklch(70%_0.27_330/0.4)] text-[oklch(70%_0.27_330)]`}
      >
        <Fixed chars={13}>{gpu}</Fixed>
      </span>
    </div>
  );
}
