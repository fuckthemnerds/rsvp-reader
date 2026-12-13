# RSVP Reader

Cross-platform **Rapid Serial Visual Presentation (RSVP)** speed reader for **Linux Wayland (AMD + NVIDIA)** and **Android**, built on **Tauri v2 + TypeScript + Vite**.

---

## Features & Architecture

- **Anti-Jitter Three-Column ORP Grid** — Anchors the optimal recognition point (ORP) pivot glyph horizontally using a fixed three-column layout (`<= 0.05 px` variance verified in Playwright across desktop and mobile viewports), hiding chrome and dimmed context lines while reading.
- **Unicode-Aware Tokenizer & Cadence Controller** — Uses `Intl.Segmenter` across scripts (Latin, Cyrillic, Arabic, Hebrew, CJK), mandatory early chunk stops on punctuation/line/paragraph breaks (`1–4` words in UI, `1–7` in engine), slow-start ramp (`1.60 → 1.00` over 10 frames), word-length & clause/sentence/paragraph pauses, and **±10 WPM** step control (`50–1500` WPM, default `300`).
- **Multi-Format Document & Web Ingestion** —
  - **EPUB / MOBI / AZW3 / FB2** via `foliate-js` + `fflate`, HTML-sanitized with `DOMPurify`, running in a Web Worker with OPF metadata & paragraph CFIs.
  - **PDF** via `PDF.js` (selectable text with multi-column `[x, x+width]` gutter detection, top/bottom 6% header/footer filtering, and hyphen rejoining) plus lazy-loaded 300-DPI `Tesseract.js` OCR fallback.
  - **Web Articles & Text Sharing** via Mozilla Readability + `DOMPurify`, native Rust HTTP (`fetch_url` with `curl -fsL` fallback), plain-text paste, desktop CLI flags (`--shared-text` / `--share` / file path), and Android `ACTION_SEND` / `ACTION_VIEW` intents (`ShareIntentPlugin.kt`).
- **SQLite Storage & Server-Free Syncthing Sync** — Local SQLite (`tauri-plugin-sql` in WAL mode) for library metadata, reading progress, annotations/highlights, sessions, and persisted typography/reader settings, paired with compact per-book state (`<md5>.json` < 15 KB) and `<md5>.notes.json` tombstone sync over any local Syncthing folder with interactive conflict resolution.
- **Pause Context ("Show on Pause")** — Reveals the surrounding chapter/article in place when paused so you can scroll, tap any word to seek, or drag-select text to highlight or add notes.
- **Linux Wayland & Typography Studio** — Bundles offline `iA Writer Quattro` (variable weight `300–800`, SIL OFL 1.1) plus system font stacks and Irlen color overlays; automatically guards proprietary NVIDIA drivers on Wayland (`__NV_DISABLE_EXPLICIT_SYNC=1`) and retries EGL initialization failures without touching pure-AMD DMABUF acceleration.

---

## Development

Enter the Nix development shell (either Flake or `shell.nix`):

```bash
nix develop
# or:
nix-shell shell.nix
```

Then install JS dependencies and run checks or dev mode:

```bash
npm install
npx tauri dev                  # Launch native Tauri dev window (Vite on http://localhost:5173)

npm run typecheck              # Strict TypeScript check
npm run check                  # Biome lint + format check (0 errors/warnings)
npm run test:coverage          # Vitest suite + v8 coverage thresholds
npm run test:jitter            # Playwright desktop anti-jitter + shortcut gate
npm run test:mobile            # Playwright mobile responsive + anti-jitter gate
cd src-tauri && cargo test     # Rust unit tests (do not nest nix-shell)
```

---

## Building Binaries

### 1. Reproducible Nix Package (Linux)

On `x86_64-linux`, the default flake package (`rsvp-reader` / `default`) uses the prebuilt GitHub Release binary (`rsvp-reader-bin`, patched with `autoPatchelfHook` and `wrapGAppsHook3`) so `nix flake update` does not recompile Rust or Vite from scratch:

```bash
nix build
./result/bin/rsvp-reader
```

To build from source instead:

```bash
nix build .#rsvp-reader-src
```

Or run without installing:

```bash
nix run github:fuckthemnerds/rsvp-reader
```

### 2. Cutting a Release

```bash
node scripts/bump-version.mjs 0.2.0
export ANDROID_KEYSTORE_PATH=/path/to/release.keystore ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=...
npm run release        # Linux + Android; or: npm run release:linux / npm run release:android
git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json nix/package.nix nix/release.json
git commit -m "chore(release): bump version to 0.2.0"
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin main --tags
```

Releases are built locally — this repo has no GitHub Actions workflows. `npm run release` (see `scripts/build-release.mjs`) verifies the version matches across `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `nix/package.nix`, then writes to `release-out/`: the Linux tarball `rsvp-reader-v<version>-x86_64-linux.tar.gz` (the prebuilt binary the Nix package fetches; its SRI hash is written to `nix/release.json`), the signed Android ARM64 `.apk` (`rsvp-reader-v<version>-android-arm64.apk`), and `SHA256SUMS.txt`. Afterwards, create the GitHub Release for `v<version>` in the web UI and upload `release-out/*` as assets.

Android signing is local: set `ANDROID_KEYSTORE_PATH` (or `ANDROID_KEYSTORE_BASE64`), `ANDROID_KEYSTORE_PASSWORD`, and `ANDROID_KEY_ALIAS` (`ANDROID_KEY_PASSWORD` is optional and falls back to the keystore password); the Android build fails without them. `npm run release:linux` needs no Android SDK or signing env.

Dependency updates follow the [update policy](docs/update-policy.md): a monthly, locally verified batch (no Dependabot version PRs), immediate bumps for security alerts, and deliberate major-version updates for the pinned toolchain.

### 3. Linux Binary (standalone, no bundling)

Inside `nix-shell shell.nix` (or `nix develop`):

```bash
npm run build:tauri
# Output: src-tauri/target/release/rsvp-reader
```

### 4. Android (`.apk` / `.aab`)

Requires an Android SDK (compile/target API 34+, minSdk 24), NDK (r26+), JDK 17+, and Rust Android targets (`nix develop` provides Android SDK/NDK/JDK tooling on nixpkgs; add Android Rust cross-targets via rustup/fenix/ci). See [docs/android-build.md](docs/android-build.md) and [docs/android-syncthing.md](docs/android-syncthing.md) for full details:

```bash
npm run android:init
npm run android:patch
npx tauri android build --apk
# Or combined:
npm run android:build
```

---

## NixOS / Home Manager Module

Add this flake as an input in your `flake.nix`:

```nix
{
  inputs.rsvp-reader = {
    url = "github:fuckthemnerds/rsvp-reader";
    inputs.nixpkgs.follows = "nixpkgs";
  };
}
```

Then import either `inputs.rsvp-reader.nixosModules.default` (NixOS) or `inputs.rsvp-reader.homeManagerModules.default` (Home Manager) and enable:

```nix
programs.rsvp-reader.enable = true;
```

---

## License

- Application code: **GNU General Public License v2.0 or later (`GPL-2.0-or-later`)** ([LICENSE](LICENSE), also declared in [package.json](package.json), [src-tauri/Cargo.toml](src-tauri/Cargo.toml), and the Nix packages)
- Third-party components, audit findings, and distribution notes: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- Bundled `iA Writer Quattro` fonts: **SIL Open Font License 1.1** ([public/fonts/OFL.txt](public/fonts/OFL.txt))
