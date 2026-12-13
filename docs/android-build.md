# Android Tauri v2 Build & Intent Testing Guide

This document describes how to initialize, patch, build, and test the Android Tauri v2 target for RSVP Reader.

---

## 1. Prerequisites

An Android-capable build host (local workstation with Android Studio / SDK or CI runner) requires:

1. **Node.js >= 22** & **npm 11.19.0** (`npm ci`)
2. **Rust toolchain (`stable`, rustc >= 1.90)** with Android cross-compilation targets:
   ```bash
   rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
   ```
3. **JDK 17+** (`JAVA_HOME` configured)
4. **Android SDK (API 24+ minSdk, API 34+ compile/target SDK)** & **Android NDK (r26+)** with environment variables:
   ```bash
   export ANDROID_HOME="$HOME/Android/Sdk"
   export NDK_HOME="$ANDROID_HOME/ndk/<ndk-version>"
   export ANDROID_NDK_HOME="$NDK_HOME"   # `nix develop` exports this one for you
   ```

---

## 2. Repeatable Project Initialization, Patching, and Build

Generated Gradle files live under `src-tauri/gen/android/` (gitignored). Custom Android native sources, manifest rules, and ProGuard keep rules are tracked under `src-tauri/android/` and applied cleanly by `scripts/patch-android-project.mjs`:

1. Initialize the Tauri v2 Android project (first time, or after upgrading `@tauri-apps/cli` / Tauri native deps):
   ```bash
   npm run android:init
   # equivalent to: npx tauri android init --ci
   ```
2. Apply tracked Share/View intent Kotlin plugin, permissions, `<intent-filter>` entries, and ProGuard rules idempotently:
   ```bash
   npm run android:patch
   # equivalent to: node scripts/patch-android-project.mjs
   ```
   What `scripts/patch-android-project.mjs` does without clobbering Tauri's `<provider>` or theme config:
   - Copies `src-tauri/android/kotlin/com/rsvp/reader/ShareIntentPlugin.kt` into `src-tauri/gen/android/app/src/main/java/com/rsvp/reader/ShareIntentPlugin.kt`.
   - Patches `src-tauri/gen/android/app/src/main/AndroidManifest.xml` to ensure `INTERNET`, `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`), `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion="29"`), `MANAGE_EXTERNAL_STORAGE`, `android:requestLegacyExternalStorage="true"`, `android:launchMode="singleTask"`, and `ACTION_SEND` / `ACTION_VIEW` intent filters for `text/plain`, `application/epub+zip`, and `application/pdf`.
   - Appends `src-tauri/android/proguard-rules.pro` (`-keep class com.rsvp.reader.ShareIntentPlugin { *; }`) inside a delimited block in `src-tauri/gen/android/app/proguard-rules.pro`.
3. Build release/debug APKs or AABs:
   ```bash
   npm run android:build
   # or split explicitly:
   npm run android:patch && npx tauri android build --apk
   ```

---

## 3. Share & Open-With Architecture

- **Rust plugin (`src-tauri/src/share_intent.rs`)**:
  - Registers `ShareIntentPlugin` on Android via `PluginApi::register_android_plugin("com.rsvp.reader", "ShareIntentPlugin")`.
  - Cold start: Frontend `startupApp` calls `getInitialSharedIntent()` (`get_initial_shared_intent`), falling back to `getInitialSharedText()`.
  - Warm start (`singleTask` + `onNewIntent`): Kotlin triggers the registered Tauri `Channel` listener, Rust authorizes any staged cache file path in `ShareIntentState`, and emits `shared-intent` to the frontend (`registerSharedIntentListener`).
  - Security boundary: Kotlin copies incoming `content://` streams into `cacheDir/shared-imports/` (capped at 150 MB, 24h TTL cleanup), and Rust `read_shared_file` rejects any path not canonicalized and explicitly allowlisted by `ShareIntentState`.

---

## 4. Testing Intents via `adb`

```bash
# 1. Share a URL (cold start or while running)
adb shell am start -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "https://example.com/article" \
  com.rsvp.reader/.MainActivity

# 2. Share highlighted plain text with a subject title
adb shell am start -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.SUBJECT "RSVP Reading Notes" \
  --es android.intent.extra.TEXT "Rapid Serial Visual Presentation removes saccadic eye movements." \
  com.rsvp.reader/.MainActivity

# 3. Open an EPUB or PDF via ACTION_VIEW
adb shell am start -a android.intent.action.VIEW \
  -d "file:///sdcard/Download/sample.epub" \
  -t "application/epub+zip" \
  com.rsvp.reader/.MainActivity
```

---

## 5. Host Verification Scope Note

The Nix desktop development shell (`shell.nix`) provides pinned Node/npm, Biome, Rust/Cargo host toolchain, and Linux GTK/WebKitGTK libraries without Android SDK/NDK or `rustup`; the flake dev shell (`nix develop`) additionally provides the Android SDK, NDK, JDK, and `android-tools`. Consequently:
- Host Rust unit tests (`cd src-tauri && cargo test`), TypeScript/Vitest intent & patch-script suites (`tests/android-intent.test.ts`), and Playwright desktop/mobile E2E checks run locally in `nix-shell shell.nix`.
- Android NDK target compilation (`cargo check --lib --target aarch64-linux-android`) and full `.apk`/`.aab` assembly run locally in an Android SDK/NDK environment (`nix develop`, or a separately installed SDK/NDK); there is no CI workflow — verification runs during development, and releases are built locally with `npm run release` (see `README.md` §2), which performs the full Android build and signing.
