#!/usr/bin/env node
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import fs from "node:fs";
import path from "node:path";

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Usage: node scripts/bump-version.mjs <semver>");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");

const updateJson = (relPath) => {
  const filePath = path.join(root, relPath);
  const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  data.version = version;
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
};

updateJson("package.json");
updateJson("src-tauri/tauri.conf.json");

const cargoPath = path.join(root, "src-tauri/Cargo.toml");
const cargoText = fs.readFileSync(cargoPath, "utf8");
const updatedCargo = cargoText.replace(
  /(\[package\][\s\S]*?\nversion\s*=\s*)"[^"]+"/,
  `$1"${version}"`,
);
if (updatedCargo === cargoText) {
  console.error("Failed to update [package] version in src-tauri/Cargo.toml");
  process.exit(1);
}
fs.writeFileSync(cargoPath, updatedCargo);

const nixPkgPath = path.join(root, "nix/package.nix");
const nixPkgText = fs.readFileSync(nixPkgPath, "utf8");
const updatedNixPkg = nixPkgText.replace(
  /(\bversion\s*=\s*)"[^"]+";/g,
  `$1"${version}";`,
);
if (updatedNixPkg === nixPkgText) {
  console.error("Failed to update version in nix/package.nix");
  process.exit(1);
}
fs.writeFileSync(nixPkgPath, updatedNixPkg);

console.log(`Updated version to ${version} in package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, and nix/package.nix`);
