#!/usr/bin/env node
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

// Build release assets locally: Linux tarball (+ nix/release.json hash) and
// signed Android ARM64 APK, plus SHA256SUMS.txt. Output: release-out/.
// Upload release-out/* to a GitHub Release for tag v<version> manually.
//
// Usage:
//   node scripts/build-release.mjs              # Linux + Android
//   node scripts/build-release.mjs --linux      # Linux only (no Android SDK needed)
//   node scripts/build-release.mjs --android    # Android only (re-execs in nix develop)
//
// Android signing (build fails without these):
//   ANDROID_KEYSTORE_PATH=/path/to/release.keystore   (or ANDROID_KEYSTORE_BASE64)
//   ANDROID_KEYSTORE_PASSWORD=...  ANDROID_KEY_ALIAS=...
//   ANDROID_KEY_PASSWORD=...       (optional; defaults to the keystore password)
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "release-out");
const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node scripts/build-release.mjs [--linux|--android]");
  process.exit(0);
}
const wantLinux = !args.includes("--android");
const wantAndroid = !args.includes("--linux");

const run = (cmd, cmdArgs, opts = {}) => {
  const res = spawnSync(cmd, cmdArgs, { cwd: root, stdio: "inherit", ...opts });
  if (res.status !== 0) {
    console.error(`Command failed: ${cmd} ${cmdArgs.join(" ")}`);
    process.exit(res.status ?? 1);
  }
};
// --- version gate (same checks the old GitHub workflow enforced) ---
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = pkg.version;
const checkEq = (label, val) => {
  if (val !== version) {
    console.error(`Version mismatch: package.json (${version}) != ${label} (${val})`);
    process.exit(1);
  }
};
const tauriConf = JSON.parse(
  fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json"), "utf8"),
);
checkEq("src-tauri/tauri.conf.json", tauriConf.version);
const cargoText = fs.readFileSync(path.join(root, "src-tauri/Cargo.toml"), "utf8");
checkEq(
  "src-tauri/Cargo.toml",
  cargoText.match(/\[package\][\s\S]*?\nversion\s*=\s*"([^"]+)"/)?.[1],
);
const nixVersions = [
  ...fs
    .readFileSync(path.join(root, "nix/package.nix"), "utf8")
    .matchAll(/version\s*=\s*"([^"]+)";/g),
].map((m) => m[1]);
if (nixVersions.length === 0 || nixVersions.some((v) => v !== version)) {
  console.error(`Version mismatch: nix/package.nix (${nixVersions.join(", ")}) != ${version}`);
  process.exit(1);
}
console.log(`Building release assets for rsvp-reader v${version}`);

fs.mkdirSync(outDir, { recursive: true });
const assets = [];

// --- Linux binary tarball + nix/release.json ---
if (wantLinux) {
  run("npm", ["run", "build:tauri"], { env: { ...process.env, NO_STRIP: "true" } });

  const stage = path.join(outDir, ".stage-linux");
  fs.rmSync(stage, { recursive: true, force: true });
  const binDir = path.join(stage, "bin");
  const icon = (size) => path.join(stage, `share/icons/hicolor/${size}/apps`);
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(icon("32x32"), { recursive: true });
  fs.mkdirSync(icon("128x128"), { recursive: true });
  fs.mkdirSync(icon("256x256"), { recursive: true });

  const binary = path.join(root, "src-tauri/target/release/rsvp-reader");
  fs.copyFileSync(binary, path.join(binDir, "rsvp-reader"));
  fs.chmodSync(path.join(binDir, "rsvp-reader"), 0o755);
  const copyIcon = (src, size) =>
    fs.copyFileSync(path.join(root, `src-tauri/icons/${src}`), path.join(icon(size), "rsvp-reader.png"));
  copyIcon("32x32.png", "32x32");
  copyIcon("128x128.png", "128x128");
  copyIcon("128x128@2x.png", "256x256");

  // GPL compliance: ship license + third-party notices + font license with the binary.
  const docDir = path.join(stage, "share/doc/rsvp-reader");
  fs.mkdirSync(docDir, { recursive: true });
  fs.copyFileSync(path.join(root, "LICENSE"), path.join(docDir, "LICENSE"));
  fs.copyFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), path.join(docDir, "THIRD_PARTY_NOTICES.md"));
  fs.copyFileSync(path.join(root, "public/fonts/OFL.txt"), path.join(docDir, "OFL.txt"));

  const tarball = `rsvp-reader-v${version}-x86_64-linux.tar.gz`;
  run("tar", ["-czf", path.join(outDir, tarball), "-C", stage, "."]);
  fs.rmSync(stage, { recursive: true, force: true });
  assets.push(tarball);

  const bytes = fs.readFileSync(path.join(outDir, tarball));
  const sri = `sha256-${crypto.createHash("sha256").update(bytes).digest("base64")}`;
  const releaseJson = {
    version,
    hashes: { "x86_64-linux": sri },
  };
  fs.writeFileSync(
    path.join(root, "nix/release.json"),
    `${JSON.stringify(releaseJson, null, 2)}\n`,
  );
  console.log(`Linux tarball: ${tarball}`);
  console.log(`Nix SRI hash:  ${sri} (written to nix/release.json - commit it)`);
}

// --- Android APK (signed) ---
if (wantAndroid) {
  if (!process.env.ANDROID_HOME) {
    if (process.env.RSVP_RELEASE_IN_NIX) {
      console.error("ANDROID_HOME is still unset inside nix develop - Android SDK env is broken");
      process.exit(1);
    }
    console.log("ANDROID_HOME unset - re-running inside `nix develop` for the Android SDK...");
    run("nix", ["develop", "--command", "node", "scripts/build-release.mjs", "--android"], {
      env: { ...process.env, RSVP_RELEASE_IN_NIX: "1" },
    });
    process.exit(0);
  }

  if (!fs.existsSync(path.join(root, "src-tauri/gen/android"))) {
    run("npm", ["run", "android:init"]);
  }
  run("npm", ["run", "android:patch"]);

  // Retry up to 3x: Gradle/Maven occasionally rate-limits (HTTP 429) cold builds.
  let built = false;
  for (let attempt = 1; attempt <= 3 && !built; attempt++) {
    console.log(`Android APK build attempt ${attempt}/3`);
    const res = spawnSync("npx", ["tauri", "android", "build", "--apk", "--target", "aarch64"], {
      cwd: root,
      stdio: "inherit",
      env: process.env,
    });
    if (res.status === 0) {
      built = true;
    } else if (attempt < 3) {
      console.log("Build failed (possible Maven/Gradle 429 rate limit); retrying in 20s...");
      spawnSync("sleep", ["20"]);
    }
  }
  if (!built) {
    console.error("Android APK build failed after 3 attempts");
    process.exit(1);
  }

  const apkRoot = path.join(root, "src-tauri/gen/android/app/build/outputs/apk");
  const findApks = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? findApks(path.join(dir, e.name)) : e.name.endsWith(".apk") ? [path.join(dir, e.name)] : [],
    );
  const rawApk = findApks(apkRoot).sort()[0];
  if (!rawApk) {
    console.error(`No APK found under ${apkRoot}`);
    process.exit(1);
  }
  console.log(`Found raw APK: ${path.relative(root, rawApk)}`);

  const buildToolsRoot = path.join(process.env.ANDROID_HOME, "build-tools");
  const buildTools = fs
    .readdirSync(buildToolsRoot)
    .sort()
    .at(-1);
  const zipalign = path.join(buildToolsRoot, buildTools, "zipalign");
  const apksigner = path.join(buildToolsRoot, buildTools, "apksigner");
  for (const tool of [zipalign, apksigner]) {
    if (!fs.existsSync(tool)) {
      console.error(`Missing Android build tool: ${tool}`);
      process.exit(1);
    }
  }

  // Signing is mandatory for a publishable APK; fail loudly instead of
  // silently shipping an unsigned artifact.
  const keystorePath = process.env.ANDROID_KEYSTORE_PATH;
  const keystoreBase64 = process.env.ANDROID_KEYSTORE_BASE64;
  const ksPassword = process.env.ANDROID_KEYSTORE_PASSWORD;
  const keyAlias = process.env.ANDROID_KEY_ALIAS;
  if ((!keystorePath && !keystoreBase64) || !ksPassword || !keyAlias) {
    console.error(
      "Android signing env incomplete. Set ANDROID_KEYSTORE_PATH (or ANDROID_KEYSTORE_BASE64), " +
        "ANDROID_KEYSTORE_PASSWORD and ANDROID_KEY_ALIAS (ANDROID_KEY_PASSWORD optional).",
    );
    process.exit(1);
  }
  let ksPath = keystorePath;
  if (!ksPath) {
    ksPath = path.join(outDir, ".release.keystore");
    fs.writeFileSync(ksPath, Buffer.from(keystoreBase64, "base64"), { mode: 0o600 });
  }
  const keyPassword = process.env.ANDROID_KEY_PASSWORD ?? ksPassword;

  const outApk = `rsvp-reader-v${version}-android-arm64.apk`;
  const aligned = path.join(outDir, ".aligned.apk");
  run(zipalign, ["-p", "-f", "4", rawApk, aligned]);
  run(apksigner, [
    "sign",
    "--ks",
    ksPath,
    "--ks-pass",
    `pass:${ksPassword}`,
    "--ks-key-alias",
    keyAlias,
    "--key-pass",
    `pass:${keyPassword}`,
    "--out",
    path.join(outDir, outApk),
    aligned,
  ]);
  run(apksigner, ["verify", "--print-certs", path.join(outDir, outApk)]);
  fs.rmSync(aligned, { force: true });
  if (!keystorePath) fs.rmSync(ksPath, { force: true });
  assets.push(outApk);
  console.log(`Android APK: ${outApk}`);
}

// --- checksums over built assets plus any already in release-out/ ---
// (a --linux/--android-only run must not drop the other asset's line)
const assetPattern = /^rsvp-reader-v[^-]+-(x86_64-linux\.tar\.gz|android-arm64\.apk)$/;
for (const f of fs.readdirSync(outDir)) {
  if (assetPattern.test(f) && !assets.includes(f)) assets.push(f);
}
if (assets.length > 0) {
  const sums = assets
    .slice()
    .sort()
    .map((name) => {
      const hex = crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(outDir, name)))
        .digest("hex");
      return `${hex}  ${name}`;
    })
    .join("\n");
  fs.writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${sums}\n`);
}

console.log(`\nDone. Assets in release-out/:`);
for (const f of fs.readdirSync(outDir).sort()) {
  if (!f.startsWith(".")) console.log(`  release-out/${f}`);
}
console.log(
  `\nNext: commit nix/release.json, push main + tag v${version}, then create the ` +
    `GitHub Release for v${version} and upload release-out/* as assets.`,
);
