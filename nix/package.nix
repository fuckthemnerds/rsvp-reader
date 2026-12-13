# Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
# SPDX-License-Identifier: GPL-2.0-or-later
{
  lib,
  buildNpmPackage,
  importNpmLock,
  rustPlatform,
  pkg-config,
  wrapGAppsHook3,
  copyDesktopItems,
  makeDesktopItem,
  openssl,
  sqlite,
  dbus,
  webkitgtk_4_1,
  gtk3,
  glib-networking,
  libsoup_3,
  librsvg,
  libayatana-appindicator,
  gsettings-desktop-schemas,
  curl,
}: let
  frontend = buildNpmPackage {
    pname = "rsvp-reader-frontend";
    version = "1.2.0";
    src = ../.;

    npmDeps = importNpmLock {
      npmRoot = ../.;
    };
    npmConfigHook = importNpmLock.npmConfigHook;
    npmFlags = ["--ignore-scripts"];

    buildPhase = ''
      runHook preBuild
      npm run build
      test ! -f dist/sql-wasm.wasm
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      cp -r dist $out
      runHook postInstall
    '';
  };
in
  rustPlatform.buildRustPackage {
    pname = "rsvp-reader";
    version = "1.2.0";
    src = ../.;

    cargoRoot = "src-tauri";
    buildAndTestSubdir = "src-tauri";
    cargoLock.lockFile = ../src-tauri/Cargo.lock;
    cargoBuildFlags = [
      "--features"
      "tauri/custom-protocol"
    ];

    # Tauri IPC/local-server tests run in CI/dev shells outside the sandbox
    doCheck = false;

    nativeBuildInputs = [
      pkg-config
      wrapGAppsHook3
      copyDesktopItems
    ];

    buildInputs = [
      openssl
      sqlite
      dbus
      webkitgtk_4_1
      gtk3
      glib-networking
      libsoup_3
      librsvg
      libayatana-appindicator
      gsettings-desktop-schemas
    ];

    preBuild = ''
      if [ -f Cargo.toml ] && [ -f tauri.conf.json ]; then
        rm -rf ../dist
        cp -r ${frontend} ../dist
      else
        rm -rf dist
        cp -r ${frontend} dist
      fi
    '';

    desktopItems = [
      (makeDesktopItem {
        name = "rsvp-reader";
        exec = "rsvp-reader %U";
        icon = "rsvp-reader";
        desktopName = "RSVP Reader";
        comment = "Cross-platform RSVP speed reader";
        categories = [
          "Office"
          "Viewer"
          "Utility"
        ];
        mimeTypes = [
          "application/epub+zip"
          "application/pdf"
          "text/plain"
        ];
        startupWMClass = "rsvp-reader";
      })
    ];

    postInstall = ''
      iconsDir="icons"
      if [ -d "src-tauri/icons" ]; then
        iconsDir="src-tauri/icons"
      fi
      install -Dm644 "$iconsDir/32x32.png" "$out/share/icons/hicolor/32x32/apps/rsvp-reader.png"
      install -Dm644 "$iconsDir/128x128.png" "$out/share/icons/hicolor/128x128/apps/rsvp-reader.png"
      install -Dm644 "$iconsDir/128x128@2x.png" "$out/share/icons/hicolor/256x256/apps/rsvp-reader.png"
    '';

    preFixup = ''
      gappsWrapperArgs+=(--prefix PATH : "${lib.makeBinPath [curl]}")
    '';

    meta = {
      description = "Cross-platform RSVP speed reader for Linux Wayland and Android";
      homepage = "https://github.com/fuckthemnerds/rsvp-reader";
      license = lib.licenses.gpl2Plus;
      mainProgram = "rsvp-reader";
      platforms = lib.platforms.linux;
    };
  }
