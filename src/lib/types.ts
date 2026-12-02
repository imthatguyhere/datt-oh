/**
 * How the app runs: with a window (`ui`) or headless (`silent`).
 */
export type AppMode = "ui" | "silent";

/**
 * Branding shown in the UI (`app` section of the config).
 */
export interface AppSection {
  /** Window and header title. */
  title?: string;
  /** Line shown under the title in the header. */
  subtitle?: string;
  /** daisyUI theme name. Parsed but not currently used (the theme is set in `index.html`). */
  theme?: string;
}

/**
 * Installer settings (`installer` section of the config).
 */
export interface InstallerSection {
  /** Datto RMM platform subdomain (e.g. "concord"); fills `{{platform}}` in the template. */
  platform?: string;
  /** Agent download URL template; supports `{{platform}}` and `{{siteUid}}`. */
  downloadUrlTemplate?: string;
  /** Where the installer is saved. */
  defaultSavePath?: string;
  /** Intended default run mode. Parsed but not currently used. */
  defaultMode?: AppMode;
  /** Exit codes treated as success (default 0 and 3010). */
  successExitCodes?: number[];
  /** Expected SHA-256 of the installer; when set, a downloaded file with a different hash is rejected. */
  sha256?: string;
}

/**
 * Defaults used when nothing else is specified (`defaults` section of the config).
 */
export interface DefaultsSection {
  /** Site id pre-selected in the UI (and used by silent mode when `/site` is omitted). */
  siteId?: string;
}

/**
 * A customer site the agent can be installed for.
 */
export interface SiteConfig {
  /** Unique id (case-insensitive) used by `/site` and `defaults.siteId`. */
  id: string;
  /** Short name shown first in the dropdown ("SHORT — Full name"). */
  shortName: string;
  /** Full customer/site name. */
  displayName: string;
  /** Datto RMM site UID (letters, digits and `-`); placed in the download URL. */
  siteUid: string;
}

/**
 * The full JSON config.
 */
export interface AppConfig {
  /** Branding. */
  app?: AppSection;
  /** Installer settings. */
  installer: InstallerSection;
  /** Defaults such as the pre-selected site. */
  defaults?: DefaultsSection;
  /** The selectable customer sites. */
  sites: SiteConfig[];
}

/**
 * Resolved startup values (CLI / env / .env) reported by the backend.
 */
export interface StartupContext {
  /** Resolved run mode (`ui` or `silent`). */
  mode: string;
  /** Whether silent mode was requested via `/silent` or `SILENT`. */
  silentUsed: boolean;
  /** Config path or URL (override, else the first default `config.json` found); `null` if none. */
  configSource: string | null;
  /** `/installerUrl` override, if any. */
  installerUrl: string | null;
  /** `/savePath` override, if any. */
  savePath: string | null;
  /** `/site` override, if any. */
  siteId: string | null;
  /** `/siteUid` override, if any. */
  siteUid: string | null;
  /** `/platform` override, if any. */
  platform: string | null;
  /** Raw extra installer arguments from `/extraArgs`. */
  extraArgs: string[];
  /** Log file path in use. */
  logPath: string;
}

/**
 * Request to build an install plan for a site. Not used by the frontend (`buildInstallPlan` takes
 * an {@link InstallRequest}, which has the same shape).
 */
export interface InstallPlanRequest {
  siteId: string;
}

/**
 * Request to install the agent for a site.
 */
export interface InstallRequest {
  siteId: string;
}

/**
 * A validated install plan: where to download from, where to save, and the installer args.
 */
export interface InstallPlan {
  /** Run mode the plan was built for. */
  mode: string;
  /** The resolved site. */
  selectedSite: SiteConfig;
  /** Final download URL (template expanded, or the `/installerUrl` override). */
  installerUrl: string;
  /** Where the installer is saved. */
  savePath: string;
  /** Raw extra arguments to pass to the installer (deduplicated); the site is not passed as an argument. */
  installerArgs: string[];
}

/**
 * Outcome of an installer download.
 */
export interface DownloadResult {
  /** Where the file was written. */
  destinationPath: string;
  /** Size in bytes. */
  fileSize: number;
  /** Download time in milliseconds. */
  durationMs: number;
  /** Whether the download completed. */
  success: boolean;
}

/**
 * Outcome of verifying a downloaded installer.
 */
export interface VerifyResult {
  /** Size in bytes. */
  fileSize: number;
  /** SHA-256 of the file (hex). */
  sha256: string;
  /** Whether the hash equals `installer.sha256`; `null` when none is configured. */
  sha256Matches: boolean | null;
  /** Authenticode status (`Valid`, `NotSigned`, ...) or `NotChecked`. */
  signatureStatus: string;
  /** Signer of the Authenticode signature, when signed. */
  signer: string | null;
  /** `false` only when the file is unusable or a configured hash does not match. */
  passed: boolean;
}

/**
 * Outcome of running the installer.
 */
export interface InstallResult {
  /** Whether the exit code is one of the configured success codes. */
  success: boolean;
  /** Process exit code, or `null` if it ended without one. */
  exitCode: number | null;
  /** Captured standard output. */
  stdout: string;
  /** Captured standard error. */
  stderr: string;
  /** Run time in milliseconds. */
  durationMs: number;
  /** Whether the exit code is 3010 (reboot needed). */
  rebootRequired: boolean;
}

/**
 * One CPU/RAM/GPU usage sample. "App" covers the main process and every process it started (for
 * example WebView2); "total" is the whole machine. Percentages are of the whole machine (0-100),
 * memory is in bytes (`ramCapacity` is the installed RAM), and the GPU values are `null` when GPU
 * counters are unavailable.
 */
export interface ResourceUsage {
  /** CPU share used by this app (%). */
  cpuApp: number;
  /** CPU share used by the whole machine (%). */
  cpuTotal: number;
  /** Working-set bytes used by this app. */
  ramApp: number;
  /** Bytes of RAM in use machine-wide. */
  ramTotal: number;
  /** Installed RAM in bytes. */
  ramCapacity: number;
  /** Busiest GPU engine load for this app (%), or `null`. */
  gpuApp: number | null;
  /** Busiest GPU engine load machine-wide (%), or `null`. */
  gpuTotal: number | null;
}
