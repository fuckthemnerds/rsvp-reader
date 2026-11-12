# Phase 21 Research: Linux File Chooser Schema Fix & In-App Native Dialogs

## 1. Problem 1: GTK File Chooser Schema Missing Crash

### Symptom
When opening any file picker or directory picker (e.g., "Import Book", "Restore Backup", "Custom Font", or Syncthing folder browser) on Linux Wayland/X11, the app crashes with:
```
(app:41743): GLib-GIO-ERROR **: 12:51:06.581: Settings schema 'org.gtk.Settings.FileChooser' is not installed
```

### Root Cause
1. In WebKitGTK and `tauri-plugin-dialog`, clicking an `<input type="file">` or invoking native file selection initializes `GtkFileChooserWidget` / `GtkFileChooserDialog`.
2. The GTK file chooser accesses GSettings with schema `"org.gtk.Settings.FileChooser"`.
3. In GLib, `g_settings_new` calls `g_error()` (aborting the entire process) if the requested schema ID cannot be found in `$GSETTINGS_SCHEMA_DIR` or any `<dir>/glib-2.0/schemas/gschemas.compiled` in `$XDG_DATA_DIRS`.
4. On NixOS and non-FHS Linux installations, `/usr/share/glib-2.0/schemas` does not exist. GTK schemas live in `/nix/store/<hash>-gtk+3-<ver>/share/gsettings-schemas/gtk+3-<ver>/glib-2.0/schemas`.
5. When `app` is launched directly (or outside wrapped binaries), `GSETTINGS_SCHEMA_DIR` is empty, and `XDG_DATA_DIRS` may not include the gtk+3 schema paths. Furthermore, `shell.nix` did not export `GSETTINGS_SCHEMA_DIR`.

### Solution Strategy
1. **Runtime Auto-Configuration in Rust (`src-tauri/src/main.rs` & `src-tauri/src/lib.rs`)**:
   - Before `tauri::Builder` and GTK/WebKitGTK initialize, inspect `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS`.
   - On Linux, locate available schema directories containing `gschemas.compiled` by scanning:
     * Candidate directories in `$XDG_DATA_DIRS`
     * Standard paths: `/usr/share/glib-2.0/schemas`, `/usr/local/share/glib-2.0/schemas`, `/run/current-system/sw/share/gsettings-schemas/`
     * Nix store paths: scan `/nix/store/*gtk+3*/share/gsettings-schemas/gtk+3-*/glib-2.0/schemas` and `/nix/store/*gsettings-desktop-schemas*/...`
   - Prepend all discovered paths to `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS`.
   - Add unit tests validating schema path discovery logic and environment variable assignment.
2. **Developer Shell Hardening (`shell.nix`)**:
   - Add `pkgs.gsettings-desktop-schemas` to `buildInputs`.
   - In `shellHook`, explicitly export `XDG_DATA_DIRS` and `GSETTINGS_SCHEMA_DIR` pointing to `${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}/glib-2.0/schemas` and desktop schemas.

---

## 2. Problem 2: Native Browser Dialogs in Desktop App

### Symptom
Deleting books triggers `window.confirm("Remove \"...\" from your library?")` or `window.confirm("Delete \"...\" from library?")`.
Error notifications trigger `window.alert(...)`.
Entering the Syncthing path manually triggers `window.prompt(...)`.

### Root Cause
1. Browser dialogs (`window.confirm`, `window.alert`, `window.prompt`) were used as quick fallbacks in earlier phases.
2. In a desktop Tauri application on Wayland/Linux, browser dialogs display as unthemed, foreign browser alert popups that clash with the Carbon dark theme and can lock Wayland focus.
3. Although `src/ui/sidebar.ts` had a primitive `showConfirmDialog`, it was not generalized, not promise-based, and not wired into book deletion or library operations.

### Call Site Audit in `src/`
- `src/ui/hub-view.ts:408` — `if (confirm(\`Remove "${book.title}" from your library?\`))`
- `src/ui/library-drawer.ts:247` — `if (confirm(\`Delete "${book.title}" from library?\`))`
- `src/ui/sidebar.ts:294` — `const res = window.prompt("Enter Syncthing directory path:");`
- `src/app/book-loader.ts:217` — `alert(\`Unsupported file type...\`)`
- `src/app/book-loader.ts:226` — `alert(\`Import error...\`)`
- `src/app/book-loader.ts:237` — `alert(\`Failed to clip URL...\`)`
- `src/ui/library-drawer.ts:146` — `alert(\`Export failed...\`)`
- `src/ui/library-drawer.ts:160` — `alert(\`Restored ... books...\`)`
- `src/ui/library-drawer.ts:166` — `alert(\`Restore failed...\`)`
- `src/ui/typography.ts:196` — `alert(\`Failed to load font...\`)`

### Solution Strategy
1. **Dedicated In-App Dialog Module (`src/ui/dialog.ts`)**:
   - Provide a Promise-based API for all dialog types:
     * `showConfirmDialog(options: ConfirmDialogOptions): Promise<boolean>`
       Supports destructive variants (`variant: "danger"` for book deletion with Carbon red `#da1e28` button), custom button labels ("Delete", "Cancel"), auto-focus, keyboard navigation (`Escape` = cancel, `Enter` = confirm), focus trap, and backward-compatible callbacks (`onConfirm`/`onCancel`).
     * `showAlertDialog(options: AlertDialogOptions): Promise<void>`
       Supports message, title ("Notice", "Error", "Info"), `variant?: "info" | "warning" | "error"`, single "OK" button, `Escape` or `Enter` to dismiss.
     * `showPromptDialog(options: PromptDialogOptions): Promise<string | null>`
       Supports message, title, input placeholder, default value, "Submit" and "Cancel" buttons. Resolves with entered text or `null` if cancelled.
   - Attach dialogs to `targetOrDocument` with fixed overlay (`position: fixed; inset: 0; z-index: 9999;`).
   - Add styles in `src/styles/app.css` conforming to Carbon dark theme (`cds--modal`, `border-radius: 0`, high-contrast text, sharp 0px corners).
2. **Exhaustive Replacement**:
   - Update `src/ui/hub-view.ts` and `src/ui/library-drawer.ts` to use `showConfirmDialog` for book deletion.
   - Update `src/app/book-loader.ts`, `src/ui/library-drawer.ts`, and `src/ui/typography.ts` to use `showAlertDialog`.
   - Update `src/ui/sidebar.ts` to use `showPromptDialog` and re-export `showConfirmDialog` from `src/ui/dialog.ts`.
3. **Verification**:
   - Comprehensive test suite in `tests/ui/dialog.test.ts`.
   - Update `tests/ui/hub-view.test.ts` and `tests/ui/sidebar.test.ts`.
   - Verify `git grep -E '(confirm|alert|prompt)\(' src/` returns 0 occurrences of browser dialogs.
