# Phase 19 Plan 01 Summary: Tauri Packaging & Platform Hardening (Linux Wayland & PLAT-06)

## Overview
Executed and verified native Linux packaging in `nix-shell` via Tauri v2, and implemented the `PLAT-06` platform and GPU renderer diagnostics command surfacing Wayland display, NVIDIA driver, DMABUF hardware acceleration, and explicit sync status in the Carbon v11 Dashboard.

## Tasks Completed

| Task | Description | Status | Commit |
|------|-------------|--------|--------|
| Task 1 | Implement platform and renderer diagnostics command (PLAT-06) | Completed | `6354745` |
| Task 2 | Build and verify native Linux Tauri bundle in nix-shell | Completed | `f1f99e5` |

## Key Changes

### 1. Tauri Backend Diagnostics (`PLAT-06`)
- Added `PlatformDiagnostics` struct in `src-tauri/src/lib.rs` reporting `os`, `wayland_active`, `nvidia_detected`, `dmabuf_disabled`, and `explicit_sync_disabled`.
- Implemented `detect_nvidia()` and `get_platform_diagnostics` command in `src-tauri/src/lib.rs`.
- Registered `get_platform_diagnostics` command in `commands.allow` (`src-tauri/permissions/commands.toml`) and in `invoke_handler`.
- Delegated `detect_nvidia_on_wayland()` in `src-tauri/src/main.rs` to `app_lib::detect_nvidia()`.
- Added Rust unit tests in `src-tauri/src/lib.rs` verifying telemetry struct fields and environment variable flags (`WEBKIT_DISABLE_DMABUF_RENDERER` and `__NV_DISABLE_EXPLICIT_SYNC`).

### 2. Frontend Telemetry & Dashboard Integration
- Updated `src/storage/dashboard.ts` with typed `PlatformDiagnostics` interface, `getPlatformDiagnostics()`, and `setMockPlatformDiagnostics()` helper for test isolation.
- Enhanced `fetchDashboardData()` to query platform diagnostics and include it in `DashboardData`.
- Enhanced Carbon v11 `createHubView` in `src/ui/hub-view.ts` with a dedicated **Graphics & Display Engine** health card displaying:
  - Operating System
  - Display Protocol (Wayland Native vs X11 / Fallback)
  - GPU Driver (NVIDIA Proprietary vs AMD / Intel / Standard)
  - DMABUF Hardware Acceleration (Enabled vs Disabled Fallback)
  - Explicit Sync Status (Standard vs Disabled __NV Guard)
- Added 8 unit tests in `tests/platform.diagnostics.test.ts` covering Tauri invoke handling, mock override, aggregate dashboard data, NVIDIA Wayland guard rendering, AMD pure-Wayland rendering, and fallback diagnostics.

### 3. Native Linux Tauri Build Pipeline
- Pinned and verified native packaging scripts in `package.json`:
  - `"build:tauri": "nix-shell shell.nix --run 'npx tauri build --no-bundle'"`
  - `"tauri:build": "nix-shell shell.nix --run 'npx tauri build'"`
- Verified `src-tauri/tauri.conf.json` bundle targets (`deb`, `appimage`) and dependencies.
- Successfully built release Linux native binary in nix-shell: `src-tauri/target/release/app`.

## Verification Results
- **Rust Unit Tests**: `npm run test:rust` -> 5 passed, 0 failed.
- **Vitest Suite**: `npm test` -> 39 test files passed, 577 tests passed.
- **TypeScript**: `npm run typecheck` -> Clean (0 errors).
- **Biome Linter**: `npm run lint` -> Clean (0 errors, 0 warnings across 90 files).
- **Frontend Build**: `npm run build` -> Clean (0 errors).
- **Native Tauri Build**: `npm run build:tauri` -> Clean release build produced at `src-tauri/target/release/app`.

## Deviations
- Fixed property initialization warning in `src/storage/dashboard.ts` flagged by Biome (`noUselessUndefinedInitialization`).
- Avoided `any` casting in `tests/platform.diagnostics.test.ts` to satisfy Biome strict lint rules.
- Added `platform: null` to mock fixture in `tests/ui/hub-view.test.ts` to maintain strict TypeScript schema compliance.

## Commits
1. `6354745`: `feat(phase-19): implement platform and renderer diagnostics command (PLAT-06)`
2. `f1f99e5`: `feat(phase-19): configure native Linux Tauri build scripts in nix-shell`
