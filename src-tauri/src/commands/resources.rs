//! Tauri command that reports CPU, memory and GPU usage for the footer badges.

use tauri::State;

use crate::models::errors::AppError;
use crate::services::resource_monitor::{ResourceMonitor, ResourceUsage};

/// Samples usage for this app (main process plus all subprocesses) and for the whole machine.
#[tauri::command]
pub async fn get_resource_usage(
    monitor: State<'_, ResourceMonitor>,
) -> Result<ResourceUsage, AppError> {
    Ok(monitor.sample())
}
