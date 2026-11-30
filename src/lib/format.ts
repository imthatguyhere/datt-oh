/** Byte units, smallest first. */
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/**
 * Formats a byte count with the largest unit that keeps the number under 1024, never going below
 * `minUnit`. Whole numbers for bytes and for values of 100 or more, one decimal otherwise.
 *
 * @param bytes - The size in bytes.
 * @param minUnit - Index into B, KB, MB, GB, TB of the smallest unit to use (0 = bytes, 1 = KB).
 * @returns For example `"512 B"`, `"45.3 MB"` or `"11.4 GB"`.
 */
export function formatBytes(bytes: number, minUnit = 0): string {
  let unit = minUnit;
  let value = bytes / 1024 ** minUnit;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = unit === 0 || value >= 100 ? Math.round(value).toString() : value.toFixed(1);
  return `${text} ${BYTE_UNITS[unit]}`;
}

/**
 * Formats a percentage compactly: one decimal below 10 (so small readings like 0.8 stay visible),
 * a whole number otherwise.
 *
 * @param value - Percentage from 0 to 100.
 * @returns For example `"0.8"` or `"42"`, with no percent sign.
 */
export function formatPercent(value: number): string {
  return value < 10 ? value.toFixed(1) : Math.round(value).toString();
}
