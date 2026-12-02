---
description: always
applyTo: "*"
---

# Documentation Maintenance Instructions

Provide project context and coding guidelines that AI should follow when generating code, answering questions, or reviewing changes.

Keep `README.md` and `FUNCTIONALITY.md` synchronized with source changes.

Update `README.md` when a change affects user-facing behavior, prerequisites, configuration, CLI flags, output/logging, architecture, module responsibilities, build commands, or release packaging.

Update `FUNCTIONALITY.md` when a change affects `src/` behavior, public/exported types, functions, constants, data flow, algorithms, configuration sources, log table structures, build scripts, release profile settings, or release packaging.

Required `README.md` structure:

- Project title and overview
- Prerequisites
- Building
- Configuration, including all environment variables
- Usage, including all CLI modes and flags
- Output, including stdout behavior, log file path pattern, and report tables
- Architecture and high-level data flow
- Modules

Required `FUNCTIONALITY.md` structure:

- Data Flow
- Configuration
- Build and release packaging when non-default build behavior exists
- One H2 section for each source module and tooling script (backend: `main.rs`, `lib.rs`, `commands/`, `services/`, `models/`; frontend: `src/lib/`, `src/state/installerStore.tsx`, `src/components/`, `src/styles.css`; tooling: `scripts/tauri.mjs`, `scripts/sites-generator.ts`)
- For each module: purpose, types, constants when applicable, public/exported functions, key internal functions when they explain behavior, and key algorithms

When editing Rust source, include documentation updates in the same change. If no documentation update is needed, note why in the final response or change notes.
