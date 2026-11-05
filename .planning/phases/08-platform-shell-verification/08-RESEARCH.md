# Phase 8: Platform & shell verification — Research

## Summary

All PLAT requirements map to Rust/CI/docs surfaces that cannot be executed on this host (no cargo). Fixes are doc/config-level where possible.

## Key findings

- `flake.nix` has NO `tauri-bundler` pin → PLAT-01 requires adding `tauri-bundler = "2.10"` (or >=2.10) constraint/pin.
- `src-tauri/Cargo.toml` uses `tauri = "2"` (build dep `tauri-build = "2"`); bundler is CLI-only.
- `src-tauri/src/lib.rs`: `hash_file_md5` reads whole file → needs streaming hash (QA-03 territory, phase 9 Rust side).
- `src-tauri/src/main.rs`: needs NVIDIA EGL auto-retry with `--disable-dmabuf` (PLAT-03).
- `src-tauri/src/lib.rs`: needs Rust test harness for NVIDIA guard, Android intent, sync fs commands (PLAT-02).
- `src-tauri/tauri.conf.json`: CSP contains `unsafe-inline`/`unsafe-eval` → PLAT-04 requires tightening (dev-only relaxation note).

## Risks

- cargo not installed on host → Rust verification documented as pending toolchain-enabled machine.
