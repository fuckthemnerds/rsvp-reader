# Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
# SPDX-License-Identifier: GPL-2.0-or-later
{
  lib,
  stdenv,
  fetchurl,
  autoPatchelfHook,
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
  release = builtins.fromJSON (builtins.readFile ./release.json);
  system = stdenv.hostPlatform.system;
  archMap = {
    "x86_64-linux" = "x86_64-linux";
  };
  arch =
    archMap.${system}
      or (throw "rsvp-reader-bin: unsupported system ${system}");
  hash =
    if (builtins.hasAttr system release.hashes) && (release.hashes.${system} != "")
    then release.hashes.${system}
    else throw "rsvp-reader-bin: no release hash for ${system} in nix/release.json";
in
  stdenv.mkDerivation {
    pname = "rsvp-reader-bin";
    version = release.version;

    src = fetchurl {
      url = "https://github.com/fuckthemnerds/rsvp-reader/releases/download/v${release.version}/rsvp-reader-v${release.version}-${arch}.tar.gz";
      inherit hash;
    };

    sourceRoot = ".";

    nativeBuildInputs = [
      autoPatchelfHook
      wrapGAppsHook3
      copyDesktopItems
    ];

    buildInputs = [
      stdenv.cc.cc.lib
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

    runtimeDependencies = [
      libayatana-appindicator
    ];

    dontConfigure = true;
    dontBuild = true;

    installPhase = ''
      runHook preInstall
      install -Dm755 bin/rsvp-reader "$out/bin/rsvp-reader"
      install -Dm644 share/icons/hicolor/32x32/apps/rsvp-reader.png "$out/share/icons/hicolor/32x32/apps/rsvp-reader.png"
      install -Dm644 share/icons/hicolor/128x128/apps/rsvp-reader.png "$out/share/icons/hicolor/128x128/apps/rsvp-reader.png"
      install -Dm644 share/icons/hicolor/256x256/apps/rsvp-reader.png "$out/share/icons/hicolor/256x256/apps/rsvp-reader.png"
      runHook postInstall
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

    preFixup = ''
      gappsWrapperArgs+=(--prefix PATH : "${lib.makeBinPath [curl]}")
    '';

    meta = {
      description = "Cross-platform RSVP speed reader for Linux Wayland and Android (prebuilt binary)";
      homepage = "https://github.com/fuckthemnerds/rsvp-reader";
      license = lib.licenses.gpl2Plus;
      mainProgram = "rsvp-reader";
      platforms = builtins.attrNames release.hashes;
      sourceProvenance = with lib.sourceTypes; [binaryNativeCode];
    };
  }
