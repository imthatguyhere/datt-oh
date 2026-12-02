//! datt-oh library entry point: startup resolution, the headless silent install flow, and the Tauri UI builder.

/// Tauri commands.
mod commands;
/// Data types.
mod models;
/// Backend services.
mod services;

use models::config::AppMode;
use models::startup::StartupArgs;
use services::arg_parser::{default_config_source, default_log_path, resolve_startup};
use services::logging::{load_dotenv, write_log};

/// Managed Tauri state shared by all commands.
pub struct AppState {
    /// Startup arguments resolved from the CLI and environment.
    pub startup: StartupArgs,
    /// Config path or URL, if one was found.
    pub config_source: Option<String>,
    /// Log file path.
    pub log_path: String,
}

/// Application entry point.
///
/// Loads `.env`, resolves startup arguments, and either runs the silent install flow
/// (then exits the process with its exit code) or launches the Tauri UI.
pub fn run() {
    load_dotenv();

    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let startup = resolve_startup(&raw_args);

    let log_path = startup.log_path.clone().unwrap_or_else(default_log_path);
    let config_source = startup.config.clone().or_else(default_config_source);

    let silent = startup.silent || startup.mode == Some(AppMode::Silent);

    write_log(&log_path, "INFO", "datt-oh starting...");
    write_log(
        &log_path,
        "INFO",
        &format!("Mode: {}", if silent { "silent" } else { "ui" }),
    );

    if silent {
        let code = run_silent(startup, config_source, log_path);
        std::process::exit(code);
    }

    let state = AppState {
        startup,
        config_source,
        log_path,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .manage(services::resource_monitor::ResourceMonitor::new())
        .invoke_handler(tauri::generate_handler![
            commands::config::get_startup_context,
            commands::config::load_config,
            commands::installer::download_installer,
            commands::installer::verify_installer,
            commands::installer::installer_exists,
            commands::installer::delete_installer,
            commands::installer::run_installer,
            commands::installer::build_install_plan,
            commands::installer::install_agent,
            commands::input::is_left_mouse_down,
            commands::resources::get_resource_usage,
        ])
        .run(tauri::generate_context!())
        .expect("error while running datt-oh application");
}

/// Runs the silent install flow synchronously by spinning up a tokio runtime.
///
/// Returns the process exit code. Panics if the runtime cannot be built.
fn run_silent(startup: StartupArgs, config_source: Option<String>, log_path: String) -> i32 {
    let rt = tokio::runtime::Runtime::new().expect("failed to build tokio runtime");
    rt.block_on(run_silent_async(startup, config_source, log_path))
}

/// The silent install flow: load config, resolve the site, build the plan, download, and run.
///
/// Returns `0` on success. On a backend error, returns that error's exit code (see
/// `AppError::exit_code`). If the installer itself fails, returns its own positive exit code, or `9`
/// when it has none.
async fn run_silent_async(
    startup: StartupArgs,
    config_source: Option<String>,
    log_path: String,
) -> i32 {
    use services::{config_loader, downloader, install_planner, process_runner, verifier};

    let source = match config_source {
        Some(s) => s,
        None => {
            write_log(&log_path, "ERROR", "Config path missing");
            return 2;
        }
    };

    write_log(&log_path, "INFO", &format!("Loading config from: {}", source));
    let config = match config_loader::load_config(&source).await {
        Ok(c) => c,
        Err(e) => {
            write_log(&log_path, "ERROR", &e.to_string());
            return e.exit_code();
        }
    };

    let site_id = match startup
        .site
        .clone()
        .or_else(|| config.defaults.as_ref().and_then(|d| d.site_id.clone()))
    {
        Some(id) => id,
        None => {
            write_log(
                &log_path,
                "ERROR",
                "Site missing and no config default exists",
            );
            return 6;
        }
    };

    let site = match config
        .sites
        .iter()
        .find(|l| l.id.eq_ignore_ascii_case(&site_id))
    {
        Some(l) => l,
        None => {
            write_log(
                &log_path,
                "ERROR",
                &format!("Invalid site id requested: {}", site_id),
            );
            let ids: Vec<&str> = config.sites.iter().map(|l| l.id.as_str()).collect();
            write_log(
                &log_path,
                "INFO",
                &format!("Available site ids: {}", ids.join(", ")),
            );
            return 7;
        }
    };

    let site_uid = startup
        .site_uid
        .clone()
        .unwrap_or_else(|| site.site_uid.clone());
    if site_uid.trim().is_empty() {
        write_log(
            &log_path,
            "ERROR",
            &format!("Matching site has empty siteUid: {}", site.id),
        );
        return 7;
    }

    let plan = match install_planner::build_install_plan(
        &config,
        &install_planner::InstallPlanInput {
            site_id: &site.id,
            site_uid_override: Some(&site_uid),
            platform_override: startup.platform.as_deref(),
            installer_url_override: startup.installer_url.as_deref(),
            save_path_override: startup.save_path.as_deref(),
            extra_args: &startup.extra_args,
            silent: true,
        },
    ) {
        Ok(p) => p,
        Err(e) => {
            write_log(&log_path, "ERROR", &e.to_string());
            return e.exit_code();
        }
    };

    write_log(
        &log_path,
        "INFO",
        &format!(
            "Site: {} ({})",
            plan.selected_site.display_name, plan.selected_site.id
        ),
    );
    write_log(&log_path, "INFO", &format!("Installer URL: {}", plan.installer_url));
    write_log(&log_path, "INFO", &format!("Save path: {}", plan.save_path));

    write_log(&log_path, "INFO", "Downloading installer...");
    match downloader::download_installer(&plan.installer_url, &plan.save_path).await {
        Ok(r) => write_log(
            &log_path,
            "INFO",
            &format!("Downloaded {} bytes in {} ms", r.file_size, r.duration_ms),
        ),
        Err(e) => {
            write_log(&log_path, "ERROR", &e.to_string());
            return e.exit_code();
        }
    }

    match verifier::verify_installer(&plan.save_path, config.installer.sha256.as_deref()).await {
        Ok(v) => {
            write_log(
                &log_path,
                "INFO",
                &format!(
                    "Verified installer: sha256={} signature={} signer={}",
                    v.sha256,
                    v.signature_status,
                    v.signer.as_deref().unwrap_or("-")
                ),
            );
            if !v.passed {
                write_log(&log_path, "ERROR", "Installer SHA-256 does not match the configured value");
                return 9;
            }
        }
        Err(e) => {
            write_log(&log_path, "ERROR", &e.to_string());
            return e.exit_code();
        }
    }

    write_log(
        &log_path,
        "INFO",
        &format!(
            "Running installer with args: {}",
            services::logging::redact_args(&plan.installer_args)
        ),
    );

    let success_codes = config
        .installer
        .success_exit_codes
        .clone()
        .unwrap_or_else(|| vec![0, 3010]);

    match process_runner::run_installer(&plan.save_path, &plan.installer_args, &success_codes).await {
        Ok(r) => {
            write_log(&log_path, "INFO", &format!("Installer exit code: {:?}", r.exit_code));
            if r.success {
                if r.reboot_required {
                    write_log(&log_path, "INFO", "Reboot required");
                }
                0
            } else {
                r.exit_code.filter(|c| *c > 0).unwrap_or(9)
            }
        }
        Err(e) => {
            write_log(&log_path, "ERROR", &e.to_string());
            e.exit_code()
        }
    }
}
