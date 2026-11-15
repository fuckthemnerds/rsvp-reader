---
phase: 21
verified: 2026-11-15T16:54:00Z
status: passed
score: 7/7 must-haves verified
is_re_verification: false
---

# Phase 21 Verification: Linux File Chooser Schema Fix & In-App Native Dialogs

## Must-Haves

### Truths

| Truth | Status | Evidence |
|-------|--------|----------|
| Linux GTK file and folder choosers avoid GLib missing schema fatal errors via GSettings auto-discovery | ✓ VERIFIED | `discover_gsettings_schema_paths()` locates compiled schema directories containing `org.gtk.Settings.FileChooser.gschema.xml` and configures `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS`. Verified by Rust unit tests and empirical inspection. |
| Tauri startup discovers Nix store and system GTK/desktop schemas and configures environment variables before GTK initializes | ✓ VERIFIED | `src-tauri/src/main.rs` invokes `app_lib::configure_gsettings_environment()` on the first line of `main()`, preceding `apply_nvidia_guard()` and `app_lib::run()`. |
| `shell.nix` provides `gsettings-desktop-schemas` and exports `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS` | ✓ VERIFIED | Verified via `nix-shell shell.nix --run "echo GSETTINGS_SCHEMA_DIR=\$GSETTINGS_SCHEMA_DIR"`. Output points to `/nix/store/...-gtk+3-3.24.52/.../glib-2.0/schemas`. |
| All browser native dialogs (`window.confirm`, `window.alert`, `window.prompt`) are completely eliminated | ✓ VERIFIED | `git grep -E '(confirm|alert|prompt)\(' src/` returned 0 matches across the entire `src/` codebase. |
| Unified in-app Carbon v11 modal system provides accessible `showConfirmDialog`, `showAlertDialog`, and `showPromptDialog` | ✓ VERIFIED | Implemented in `src/ui/dialog.ts` with `role="dialog"`, `role="alertdialog"`, Tab/Shift+Tab focus trap, Escape dismissal, Enter confirmation, and sharp Carbon dark styling. |
| Book deletion in Dashboard and Library Drawer uses in-app confirmation modal with danger button | ✓ VERIFIED | `src/ui/hub-view.ts` and `src/ui/library-drawer.ts` call `showConfirmDialog` with `variant: "danger"`. Verified in unit tests. |
| Vitest and Rust test suites pass cleanly | ✓ VERIFIED | 629 of 629 Vitest tests passed across 42 test files (`tests/ui/dialog.test.ts` passed 16/16). 9 of 9 Rust tests passed in `cargo test`. `npm run typecheck` and `npm run lint` passed with 0 errors. |

### Artifacts

| Path | Exists | Substantive | Wired |
|------|--------|-------------|-------|
| `src-tauri/src/main.rs` | ✓ | ✓ | ✓ Called before GTK init |
| `src-tauri/src/lib.rs` | ✓ | ✓ | ✓ Exported & tested |
| `shell.nix` | ✓ | ✓ | ✓ Evaluated by nix-shell |
| `src/ui/dialog.ts` | ✓ | ✓ | ✓ Imported across UI |
| `tests/ui/dialog.test.ts` | ✓ | ✓ | ✓ Executed in Vitest |
| `src/styles/app.css` | ✓ | ✓ | ✓ Styled Carbon tokens |

### Key Links

| From | To | Via | Status |
|------|-----|-----|--------|
| `src-tauri/src/main.rs` | `src-tauri/src/lib.rs` | `app_lib::configure_gsettings_environment()` | ✓ WIRED |
| `src/ui/hub-view.ts` | `src/ui/dialog.ts` | `showConfirmDialog` | ✓ WIRED |
| `src/ui/library-drawer.ts` | `src/ui/dialog.ts` | `showConfirmDialog` & `showAlertDialog` | ✓ WIRED |
| `src/app/book-loader.ts` | `src/ui/dialog.ts` | `showAlertDialog` | ✓ WIRED |
| `src/ui/typography.ts` | `src/ui/dialog.ts` | `showAlertDialog` | ✓ WIRED |
| `src/ui/sidebar.ts` | `src/ui/dialog.ts` | `showPromptDialog` & `showConfirmDialog` | ✓ WIRED |

## Verification Execution & Commands

1. **Browser Dialog Grep Check**:
   - Command: `git grep -E '(confirm|alert|prompt)\(' src/`
   - Output: Empty / Exit code 1 (0 matches).
2. **Vitest Dialog Unit Tests**:
   - Command: `nix-shell shell.nix --run "npm test tests/ui/dialog.test.ts"`
   - Output: 16 passed (16 tests in 110ms).
3. **Full Vitest Test Suite**:
   - Command: `nix-shell shell.nix --run "npm test"`
   - Output: 42 passed (42 test files, 629 tests passed).
4. **Rust Unit Tests**:
   - Command: `nix-shell shell.nix --run "cd src-tauri && cargo test"`
   - Output: 9 passed (0 failed). Both `test_discover_gsettings_schema_paths_does_not_panic` and `test_configure_gsettings_environment` passed.
5. **TypeScript Check**:
   - Command: `nix-shell shell.nix --run "npm run typecheck"`
   - Output: Clean exit code 0, 0 errors.
6. **Biome Linting**:
   - Command: `nix-shell shell.nix --run "npm run lint"`
   - Output: 95 files checked, exit code 0, 0 errors.
7. **Frontend Build**:
   - Command: `nix-shell shell.nix --run "npm run build"`
   - Output: `tsc --noEmit && vite build` succeeded in 305ms.
8. **Nix Shell Environment**:
   - Command: `nix-shell shell.nix --run "echo GSETTINGS_SCHEMA_DIR=\$GSETTINGS_SCHEMA_DIR"`
   - Output: Contains valid Nix store gtk3 and gsettings-desktop-schemas paths where `org.gtk.Settings.FileChooser.gschema.xml` and `gschemas.compiled` reside.

## Anti-Patterns Found

None. No `TODO`, `FIXME`, or stub implementations in the newly created or modified files.

## Human Verification Needed

1. **Visual Appearance of Carbon Modals**:
   - **Test**: Trigger a book deletion, error alert, or manual Syncthing prompt in the Tauri desktop window.
   - **Expected**: Dark theme Carbon v11 modal renders centered with sharp corners (`border-radius: 0;`), high contrast text, and proper button accent colors (red for danger, blue for primary).
   - **Why human**: Visual styling confirmation on live display.

## Verdict

Status: passed
Phase: 21
Score: 7/7 must-haves verified. All success criteria met with zero defects.
