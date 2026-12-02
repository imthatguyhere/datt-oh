import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AppConfig,
  InstallPlan,
  InstallResult,
  SiteConfig,
  StartupContext,
  VerifyResult,
} from "../lib/types";
import { extractErrorMessage } from "../lib/errors";
import * as api from "../lib/tauri";

/**
 * Lifecycle phase of the install flow.
 */
export type InstallPhase =
  | "loading"
  | "ready"
  | "confirming"
  | "downloading"
  | "verifying"
  | "running"
  | "complete"
  | "failed";

/**
 * Severity of a log entry.
 */
export type LogLevel = "info" | "error" | "success";

/**
 * One line in the on-screen log.
 */
export interface LogEntry {
  /** Unique, increasing id (React key). */
  id: number;
  /** Local time the entry was added (`toLocaleTimeString`). */
  time: string;
  /** Severity. */
  level: LogLevel;
  /** Text shown. */
  message: string;
}

/**
 * A yes/no question shown in a modal dialog.
 */
export interface ConfirmRequest {
  /** Dialog heading. */
  title: string;
  /** Body text. */
  message: string;
  /** Label/value rows shown under the message. */
  details?: { label: string; value: string }[];
  /** Highlighted warnings (e.g. an unsigned installer), shown above the details. */
  warnings?: string[];
  /** Label of the confirm (yes) button. */
  confirmLabel: string;
  /** Label of the cancel (no) button; ignored for a `notice`. */
  cancelLabel: string;
  /** Styles the confirm button as destructive (red). */
  danger?: boolean;
  /** Shows only the confirm button, as an acknowledgement of information rather than a question. */
  notice?: boolean;
  /** Counts down this many seconds on the confirm button (` [Ns]`), then answers yes by itself. */
  autoAcknowledgeSeconds?: number;
}

/** Module-level counter that hands out the next {@link LogEntry} id. */
let nextLogId = 1;

/**
 * Builds the warning lines shown in a run confirmation for a verified installer.
 *
 * @param v - The verification result.
 * @returns Warning messages; empty when nothing needs flagging.
 */
function verifyWarnings(v: VerifyResult): string[] {
  const warnings: string[] = [];
  if (v.signatureStatus !== "Valid") {
    warnings.push(
      v.signatureStatus === "NotChecked"
        ? "The digital signature could not be checked."
        : `The digital signature is not valid (${v.signatureStatus}).`,
    );
  }
  if (v.sha256Matches === null) {
    warnings.push("No expected SHA-256 is configured, so the hash was not compared.");
  }
  return warnings;
}

/**
 * Builds the detail rows shown in a confirmation for a verified installer.
 *
 * @param savePath - Path of the installer file.
 * @param v - The verification result.
 * @returns Label/value rows (file, size, hash, signature).
 */
function verifyDetails(savePath: string, v: VerifyResult): { label: string; value: string }[] {
  return [
    { label: "File", value: savePath },
    { label: "Size", value: `${v.fileSize.toLocaleString()} bytes` },
    { label: "SHA-256", value: v.sha256 },
    { label: "Signature", value: v.signatureStatus },
    ...(v.signer ? [{ label: "Signed by", value: v.signer }] : []),
  ];
}

/**
 * Everything the installer context exposes to components.
 */
interface InstallerContextValue {
  /** Current lifecycle phase. */
  phase: InstallPhase;
  /** Startup context from the backend; `null` until loaded. */
  startup: StartupContext | null;
  /** App version from the binary; `null` until loaded. */
  appVersion: string | null;
  /** The loaded config; `null` until loaded (or if loading failed). */
  config: AppConfig | null;
  /** Message of the last failure; `null` when none. */
  error: string | null;
  /** The chosen site, or `null` when none (the placeholder) is chosen. */
  selectedSite: SiteConfig | null;
  /** The plan built by the current install attempt, if any. */
  plan: InstallPlan | null;
  /** The result of the last installer run, if any. */
  result: InstallResult | null;
  /** On-screen log entries, oldest first. */
  logs: LogEntry[];
  /** The open dialog, or `null`. */
  confirm: ConfirmRequest | null;
  /** Answers the open dialog. */
  answerConfirm: (yes: boolean) => void;
  /** Selects a site by id. */
  selectSite: (id: string) => void;
  /** Runs the full install flow for the selected site. */
  install: () => Promise<void>;
  /** Returns to `ready`, clearing plan, result and error. */
  reset: () => void;
  /** Offers to delete the installer file at the save path. */
  cleanup: () => Promise<void>;
}

/**
 * React context holding the installer state; use {@link useInstaller} to read it.
 */
const InstallerContext = createContext<InstallerContextValue | null>(null);

/**
 * Owns the install state machine: loads startup context and config, tracks the selected
 * site, runs the install, collects log entries, handles leftover-installer prompts, and offers to
 * delete the installer when the window is closed.
 *
 * @param props - Provider props.
 * @param props.children - The component tree that may call {@link useInstaller}.
 * @returns The context provider.
 */
export function InstallerProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<InstallPhase>("loading");
  const [startup, setStartup] = useState<StartupContext | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [result, setResult] = useState<InstallResult | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const confirmResolver = useRef<((yes: boolean) => void) | null>(null);
  //=-- Mirrors `phase` for the window-close handler, which is registered once and must not go stale.
  const phaseRef = useRef<InstallPhase>("loading");
  phaseRef.current = phase;
  //=-- True while the exit prompt is open, so a second close request cannot stack another dialog.
  const exitPrompting = useRef(false);

  /**
   * Shows a yes/no dialog and waits for the answer.
   *
   * @param request - The question to show.
   * @returns `true` for yes, `false` for no.
   */
  const ask = useCallback((request: ConfirmRequest) => {
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve;
      setConfirm(request);
    });
  }, []);

  /**
   * Answers the open dialog and closes it.
   *
   * @param yes - The user's answer.
   */
  const answerConfirm = useCallback((yes: boolean) => {
    const resolve = confirmResolver.current;
    confirmResolver.current = null;
    setConfirm(null);
    resolve?.(yes);
  }, []);

  /**
   * Appends a timestamped entry to the on-screen log.
   *
   * @param level - Severity of the entry.
   * @param message - Text to show.
   */
  const addLog = useCallback((level: LogLevel, message: string) => {
    //=-- Build the entry (and take its id) outside the state updater: React may run an updater more
    //=-- than once (StrictMode, queued-update replays), and an impure id there yields duplicate keys.
    const entry: LogEntry = {
      id: nextLogId++,
      time: new Date().toLocaleTimeString(),
      level,
      message,
    };
    setLogs((prev) => [...prev, entry]);
  }, []);

  /**
   * Offers to delete the installer file at `savePath`. Does nothing when no file is there. Leaves
   * the install phase untouched, and never throws: a failure is logged and counts as "kept".
   *
   * @param savePath - Path of the installer file.
   * @param message - Question text shown in the dialog.
   * @returns `"none"` (no file), `"deleted"`, or `"kept"` (declined or the delete failed).
   */
  const promptDeleteInstaller = useCallback(
    async (savePath: string, message: string): Promise<"none" | "deleted" | "kept"> => {
      try {
        if (!(await api.installerExists(savePath))) return "none";
        const deleteOk = await ask({
          title: "Delete the downloaded installer?",
          message,
          details: [{ label: "File", value: savePath }],
          confirmLabel: "Yes, delete",
          cancelLabel: "No, keep it",
          danger: true,
        });
        if (!deleteOk) {
          addLog("info", `Kept the installer at ${savePath}`);
          return "kept";
        }
        await api.deleteInstaller(savePath);
        addLog("success", `Deleted ${savePath}`);
        return "deleted";
      } catch (e) {
        addLog("error", `Could not clean up the installer: ${extractErrorMessage(e)}`);
        return "kept";
      }
    },
    [addLog, ask],
  );

  /**
   * Runs the installer at `savePath`, records the outcome in the phase, result and log, then offers
   * to delete the installer file whether the install succeeded or failed.
   *
   * @param savePath - Path of the installer executable.
   * @param args - Command-line arguments for the installer.
   * @param successCodes - Exit codes treated as success.
   */
  const runAt = useCallback(
    async (savePath: string, args: string[], successCodes: number[]) => {
      setPhase("running");
      addLog("info", "Running installer...");
      let succeeded = false;
      try {
        const res = await api.runInstaller(savePath, args, successCodes);
        setResult(res);

        if (res.success) {
          succeeded = true;
          const reboot = res.rebootRequired ? " — a reboot may be required" : "";
          addLog(
            "success",
            `Installer finished successfully (exit code ${res.exitCode ?? "n/a"})${reboot}`,
          );
          setPhase("complete");
        } else {
          const msg = `Installer exited with code ${res.exitCode ?? "unknown"}.`;
          addLog("error", msg);
          setError(msg);
          setPhase("failed");
        }
      } catch (e) {
        //=-- The installer could not even be launched (e.g. elevation required).
        const msg = extractErrorMessage(e);
        addLog("error", `Install failed: ${msg}`);
        setError(msg);
        setPhase("failed");
      }

      await promptDeleteInstaller(
        savePath,
        succeeded
          ? "The install finished. Delete the installer file?"
          : "The install failed. Delete the installer file? Keep it if you want to retry.",
      );
    },
    [addLog, promptDeleteInstaller],
  );

  /**
   * Handles an installer left on disk from an earlier run: verifies it, shows its details, and
   * asks to install it or (if declined) delete it. Declining both keeps the file. A file whose
   * hash does not match the configured value is never offered for install, only for deletion.
   * Used at startup and again when Install Agent is pressed.
   *
   * @param savePath - Where the installer would be saved; falsy skips the check.
   * @param extraArgs - Extra installer arguments to pass if the user runs the existing file.
   * @param cfg - The loaded config (expected hash, success codes).
   * @param isCancelled - Reports whether the calling effect was cancelled.
   * @returns `"none"` (no file / no path), `"ran"` (user ran it), `"deleted"`, `"kept"` (declined
   * both), or `"cancelled"` (the calling effect was cancelled mid-check).
   */
  const handleExistingInstaller = useCallback(
    async (
      savePath: string | null | undefined,
      extraArgs: string[],
      cfg: AppConfig,
      isCancelled: () => boolean,
    ): Promise<"none" | "ran" | "deleted" | "kept" | "cancelled"> => {
      if (!savePath) {
        addLog("info", "No installer save path is configured; skipping the leftover-installer check.");
        return "none";
      }
      const exists = await api.installerExists(savePath);
      if (isCancelled()) return "cancelled";
      if (!exists) {
        addLog("info", `No existing installer at ${savePath}`);
        return "none";
      }

      addLog("info", `Found an existing installer at ${savePath}`);
      setPhase("verifying");
      const v = await api.verifyInstaller(savePath, cfg.installer.sha256);
      if (isCancelled()) return "cancelled";
      addLog("info", `SHA-256: ${v.sha256}`);
      addLog(
        v.signatureStatus === "Valid" ? "success" : "info",
        `Signature: ${v.signatureStatus}${v.signer ? ` (${v.signer})` : ""}`,
      );

      setPhase("confirming");
      if (v.passed) {
        const installOk = await ask({
          title: "Installer already downloaded",
          message: "An installer from an earlier run is on disk. Run it now?",
          warnings: verifyWarnings(v),
          details: verifyDetails(savePath, v),
          confirmLabel: "Yes, install",
          cancelLabel: "No",
        });
        if (installOk) {
          const args = [...new Set(extraArgs)];
          await runAt(savePath, args, cfg.installer.successExitCodes ?? [0, 3010]);
          return "ran";
        }
      } else {
        const msg = `Existing installer SHA-256 ${v.sha256} does not match the configured value.`;
        addLog("error", msg);
      }

      const deleteOk = await ask({
        title: "Delete the downloaded installer?",
        message: v.passed
          ? "The installer will be kept unless you delete it."
          : "This file does not match the configured SHA-256 and should not be run. Delete it?",
        details: verifyDetails(savePath, v),
        confirmLabel: "Yes, delete",
        cancelLabel: "Keep it",
      });
      if (deleteOk) {
        await api.deleteInstaller(savePath);
        addLog("success", `Deleted ${savePath}`);
      } else {
        addLog("info", `Kept the existing installer at ${savePath}`);
      }
      setPhase("ready");
      return deleteOk ? "deleted" : "kept";
    },
    [addLog, ask, runAt],
  );

  //=-- Load startup context and config on mount.
  useEffect(() => {
    let cancelled = false;

    /**
     * Loads startup context, config and app version on mount. Results are discarded if the
     * effect was cancelled (React StrictMode double-mounts in development).
     */
    async function init() {
      try {
        const ctx = await api.getStartupContext();
        if (cancelled) return;
        api.getAppVersion().then((v) => !cancelled && setAppVersion(v)).catch(() => {});
        setStartup(ctx);
        //=-- Logged after the cancel check so StrictMode's dev double-mount only logs once.
        addLog("info", "Starting datt-oh...");
        addLog("info", `Mode: ${ctx.mode}`);

        if (!ctx.configSource) {
          const msg =
            "No configuration source found. Provide a config path or URL via CLI, environment, or .env.";
          addLog("error", msg);
          setError(msg);
          setPhase("failed");
          return;
        }

        addLog("info", `Loading config from: ${ctx.configSource}`);
        const cfg = await api.loadConfig(ctx.configSource);
        if (cancelled) return;
        setConfig(cfg);
        if (cfg.app?.title) void api.setWindowTitle(cfg.app.title);

        //=-- Pre-select only a configured default that matches a site; otherwise leave the placeholder.
        const defaultId = cfg.defaults?.siteId;
        setSelectedSiteId(cfg.sites.some((s) => s.id === defaultId) ? (defaultId ?? null) : null);

        addLog("success", `Loaded config with ${cfg.sites.length} site(s)`);
        setPhase("ready");

        //=-- A leftover installer is offered for install/delete before the user picks a site.
        try {
          await handleExistingInstaller(
            ctx.savePath ?? cfg.installer.defaultSavePath,
            ctx.extraArgs,
            cfg,
            () => cancelled,
          );
        } catch (e) {
          //=-- A problem with the leftover file must not look like a config failure.
          if (cancelled) return;
          const msg = extractErrorMessage(e);
          addLog("error", `Could not handle the existing installer: ${msg}`);
          setError(msg);
          setPhase("failed");
        }
      } catch (e) {
        if (cancelled) return;
        const msg = extractErrorMessage(e);
        addLog("error", `Failed to load config: ${msg}`);
        setError(msg);
        setPhase("failed");
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [addLog, handleExistingInstaller]);

  //=-- On window close, offer to delete an installer still on disk. The window waits for this handler,
  //=-- then closes. Skipped while a step is active (never delete under a running install/download) or
  //=-- while another dialog is already asking about the file. Failures are logged and never block exit.
  useEffect(() => {
    const savePath = startup?.savePath ?? config?.installer.defaultSavePath;
    if (!savePath) return;

    let disposed = false;
    let unlisten: () => void = () => {};

    void api
      .onCloseRequested(async (preventClose) => {
        if (exitPrompting.current) {
          preventClose();
          return;
        }
        const p = phaseRef.current;
        if (p === "downloading" || p === "verifying" || p === "running") return;
        if (confirmResolver.current) return;

        exitPrompting.current = true;
        try {
          await promptDeleteInstaller(savePath, "The installer is still on disk. Delete it before closing?");
        } finally {
          exitPrompting.current = false;
        }
      })
      .then((u) => {
        if (disposed) u();
        else unlisten = u;
      });

    return () => {
      disposed = true;
      unlisten();
    };
  }, [startup, config, promptDeleteInstaller]);

  /**
   * Manual cleanup (paint-brush button): offers to delete the installer file at the save path, and logs
   * when there is nothing to delete.
   */
  const cleanup = useCallback(async () => {
    const savePath = startup?.savePath ?? config?.installer.defaultSavePath;
    if (!savePath) {
      addLog("info", "No installer save path is configured; nothing to clean up.");
      return;
    }
    const outcome = await promptDeleteInstaller(
      savePath,
      "Delete the installer file left over from an earlier install?",
    );
    if (outcome === "none") {
      addLog("info", `Nothing to clean up at ${savePath}`);
      //=-- Tell the user, and let the notice dismiss itself after 15 s (the dialog cancels its own timer on early close).
      await ask({
        title: "Nothing to clean up",
        message: "No installer file was found at the save path, so there is nothing to delete.",
        details: [{ label: "File", value: savePath }],
        confirmLabel: "Acknowledge",
        cancelLabel: "",
        notice: true,
        autoAcknowledgeSeconds: 15,
      });
    }
  }, [startup, config, addLog, ask, promptDeleteInstaller]);

  /** The config site matching `selectedSiteId` (exact id), or `null`. */
  const selectedSite = useMemo(
    () => config?.sites.find((loc) => loc.id === selectedSiteId) ?? null,
    [config, selectedSiteId],
  );

  /**
   * Selects a site and clears any previous plan, result and error. A `failed` phase returns to
   * `ready`; other phases are kept.
   *
   * @param id - The site id to select.
   */
  const selectSite = useCallback((id: string) => {
    setSelectedSiteId(id);
    setPlan(null);
    setResult(null);
    setError(null);
    setPhase((prev) => (prev === "failed" ? "ready" : prev));
  }, []);

  /**
   * Runs the install: build the plan, offer any installer already on disk (running it ends the
   * flow), ask to proceed, download, verify (a configured-hash mismatch fails), ask again, then run
   * it, updating the phase and log as each step completes, is declined, or fails. Declining
   * returns to `ready`.
   */
  const install = useCallback(async () => {
    if (!selectedSiteId) {
      const msg = "Please select a site first.";
      addLog("error", msg);
      setError(msg);
      setPhase("failed");
      return;
    }

    setError(null);
    setResult(null);
    setPlan(null);

    try {
      //=-- 1. Build and validate the plan on the backend (before any download).
      const p = await api.buildInstallPlan({
        siteId: selectedSiteId,
      });
      setPlan(p);
      addLog("info", `Site UID: ${p.selectedSite.siteUid}`);
      addLog("info", `Installer URL: ${p.installerUrl}`);
      addLog("info", `Save path: ${p.savePath}`);

      //=-- 1b. An installer already on disk is offered first. If the user runs it, we are done; if
      //=-- they delete it or decline both, the flow continues and a fresh download replaces the file.
      if (config) {
        const existing = await handleExistingInstaller(p.savePath, p.installerArgs, config, () => false);
        if (existing === "ran") return;
      }

      //=-- 2. Confirm before anything is downloaded.
      setPhase("confirming");
      const startOk = await ask({
        title: "Install the Datto RMM agent?",
        message:
          "The installer will be downloaded and verified, and you will be asked again before it runs.",
        details: [
          { label: "Site", value: `${p.selectedSite.shortName} — ${p.selectedSite.displayName}` },
          { label: "Site UID", value: p.selectedSite.siteUid },
          { label: "Download from", value: p.installerUrl },
        ],
        confirmLabel: "Yes, download",
        cancelLabel: "No",
      });
      if (!startOk) {
        addLog("info", "Install cancelled before download.");
        setPhase("ready");
        return;
      }

      //=-- 3. Download.
      setPhase("downloading");
      addLog("info", "Downloading installer...");
      const dl = await api.downloadInstaller(p.installerUrl, p.savePath);
      addLog("success", `Downloaded ${dl.fileSize} bytes in ${dl.durationMs} ms`);

      //=-- 4. Verify the downloaded file (hash, configured checksum, signature).
      setPhase("verifying");
      addLog("info", "Verifying installer...");
      const v = await api.verifyInstaller(p.savePath, config?.installer.sha256);
      addLog("info", `SHA-256: ${v.sha256}`);
      addLog(
        v.signatureStatus === "Valid" ? "success" : "info",
        `Signature: ${v.signatureStatus}${v.signer ? ` (${v.signer})` : ""}`,
      );
      if (!v.passed) {
        throw new Error(`Installer SHA-256 ${v.sha256} does not match the configured value.`);
      }
      if (v.sha256Matches) addLog("success", "SHA-256 matches the configured value.");

      //=-- 5. Confirm before running.
      setPhase("confirming");
      const runOk = await ask({
        title: "Run the installer?",
        message: "The download was verified. Run it now?",
        warnings: verifyWarnings(v),
        details: verifyDetails(p.savePath, v),
        confirmLabel: "Yes, install",
        cancelLabel: "No",
      });
      if (!runOk) {
        addLog("info", `Install cancelled before running. The downloaded file was kept at ${p.savePath}`);
        setPhase("ready");
        return;
      }

      //=-- 6. Run.
      await runAt(p.savePath, p.installerArgs, config?.installer.successExitCodes ?? [0, 3010]);
    } catch (e) {
      const msg = extractErrorMessage(e);
      addLog("error", `Install failed: ${msg}`);
      setError(msg);
      setPhase("failed");
    }
  }, [selectedSiteId, config, addLog, ask, runAt, handleExistingInstaller]);

  /**
   * Returns to the ready state, clearing the plan, result and error.
   */
  const reset = useCallback(() => {
    setPhase("ready");
    setPlan(null);
    setResult(null);
    setError(null);
  }, []);

  /** The memoized context value handed to the provider. */
  const value = useMemo<InstallerContextValue>(
    () => ({
      phase,
      startup,
      appVersion,
      config,
      error,
      selectedSite,
      plan,
      result,
      logs,
      confirm,
      answerConfirm,
      selectSite,
      install,
      reset,
      cleanup,
    }),
    [
      phase,
      startup,
      appVersion,
      config,
      error,
      selectedSite,
      plan,
      result,
      logs,
      confirm,
      answerConfirm,
      selectSite,
      install,
      reset,
      cleanup,
    ],
  );

  return <InstallerContext.Provider value={value}>{children}</InstallerContext.Provider>;
}

/**
 * Reads the installer context.
 *
 * @throws If called outside an {@link InstallerProvider}.
 * @returns The installer state and actions.
 */
export function useInstaller(): InstallerContextValue {
  const ctx = useContext(InstallerContext);
  if (!ctx) {
    throw new Error("useInstaller must be used within an InstallerProvider");
  }
  return ctx;
}
