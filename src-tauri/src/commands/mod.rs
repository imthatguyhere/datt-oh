//! Tauri command surface exposed to the React frontend.

/// Startup context and config commands.
pub mod config;
/// Install planning, download, and run commands.
pub mod installer;
/// Low-level input queries (mouse button state).
pub mod input;
/// CPU, memory and GPU usage for the footer badges.
pub mod resources;
