# Phase 21 Plan 01 Summary: Linux File Chooser Schema Discovery & Environment Hardening (PLAT-09)

## Overview
Implemented `PLAT-09` by resolving the Linux WebKitGTK / GtkFileChooser missing schema crash (`GLib-GIO-ERROR: Settings schema 'org.gtk.Settings.FileChooser' is not installed`). Configured dynamic GSettings schema path discovery and environment variable configuration (`GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS`) at application startup in Rust before GTK initializes, and hardened `shell.nix` with `gsettings-desktop-schemas` and explicit schema environment variables.

## Tasks Completed

| Task | Description | Status | Commit |
|------|-------------|--------|--------|
| Task 1 | Add GTK schema discovery and environment guard in Rust main and lib | Completed | `dab7496` |
| Task 2 | Hardening developer environment in shell.nix | Completed | `caad12f` |

## Key Changes

### 1. Rust Startup Guard (`src-tauri/src/lib.rs`, `src-tauri/src/main.rs`)
- Implemented `discover_gsettings_schema_paths() -> Vec<std::path::PathBuf>`:
  - Scans candidate schema directories from existing `XDG_DATA_DIRS`.
  - Checks NixOS system profile path: `/run/current-system/sw/share/gsettings-schemas/*/glib-2.0/schemas`.
  - Checks standard Linux distribution paths: `/usr/share/glib-2.0/schemas` and `/usr/local/share/glib-2.0/schemas`.
  - Checks Nix store `/nix/store` for `gtk+3-*` and `gsettings-desktop-schemas-*` containing `share/gsettings-schemas/*/glib-2.0/schemas`.
  - Only includes directories where `gschemas.compiled` exists, preventing invalid paths.
- Implemented `configure_gsettings_environment()`:
  - Discovers existing schema directories on Linux.
  - Prepends valid paths to `GSETTINGS_SCHEMA_DIR`.
  - Extracts the parent data directory for each schema path (`share/gsettings-schemas/*` root) and prepends to `XDG_DATA_DIRS`.
- Updated `src-tauri/src/main.rs`:
  - Calls `app_lib::configure_gsettings_environment()` before `apply_nvidia_guard()` and `app_lib::run()`.
- Added Rust unit tests:
  - `test_discover_gsettings_schema_paths_does_not_panic`: Verifies paths contain `gschemas.compiled` without panicking.
  - `test_configure_gsettings_environment`: Verifies environment variables are populated with discovered paths.

### 2. Developer Shell Hardening (`shell.nix`)
- Added `pkgs.gsettings-desktop-schemas` to `buildInputs`.
- In `shellHook`, exported `XDG_DATA_DIRS` pointing to both `${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/...` and `${pkgs.gtk3}/share/gsettings-schemas/...`.
- In `shellHook`, exported `GSETTINGS_SCHEMA_DIR` pointing to the respective `glib-2.0/schemas` directories.

## Verification Results
- **Rust Unit Tests**: `npm run test:rust` -> All 9 unit tests passed:
  - `test_discover_gsettings_schema_paths_does_not_panic ... ok`
  - `test_configure_gsettings_environment ... ok`
  - All existing sync, hash, and diagnostics tests passed.
- **Nix Shell Environment**:
  - `test -n "$GSETTINGS_SCHEMA_DIR"` passed.
  - `GSETTINGS_SCHEMA_DIR` points to valid `gtk+3-3.24.52/share/gsettings-schemas/gtk+3-3.24.52/glib-2.0/schemas` containing `gschemas.compiled`.
- **TypeScript**: `npm run typecheck` -> Clean (0 errors).
- **Vitest Suite**: `npm test` -> 41 test files passed, 611 tests passed.

## Commits
1. `dab7496`: `feat(phase-21): add GTK schema discovery and environment guard in Rust`
2. `caad12f`: `feat(phase-21): export GTK schema environment in shell.nix`
