# Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
# SPDX-License-Identifier: GPL-2.0-or-later
{
  description = "RSVP Reader dev shell, package, and NixOS/Home Manager modules";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
  }:
    flake-utils.lib.eachDefaultSystem (
      system: let
        pkgs = nixpkgs.legacyPackages.${system};
        pkgsUnfree = import nixpkgs {
          inherit system;
          config = {
            allowUnfree = true;
            android_sdk.accept_license = true;
          };
        };
        libraryPath = "${pkgsUnfree.stdenv.cc.cc.lib}/lib:${pkgsUnfree.glib}/lib:${pkgsUnfree.pango}/lib:${pkgsUnfree.atk}/lib:${pkgsUnfree.gtk3}/lib:${pkgsUnfree.webkitgtk_4_1}/lib:${pkgsUnfree.cairo}/lib:${pkgsUnfree.librsvg}/lib:${pkgsUnfree.libappindicator}/lib:${pkgsUnfree.freetype}/lib:${pkgsUnfree.harfbuzz}/lib:${pkgsUnfree.libpng}/lib:${pkgsUnfree.zlib}/lib:${pkgsUnfree.libjpeg}/lib:${pkgsUnfree.fontconfig}/lib:${pkgsUnfree.libx11}/lib:${pkgsUnfree.libxcb}/lib:${pkgsUnfree.libxkbcommon}/lib:${pkgsUnfree.libdrm}/lib:${pkgsUnfree.mesa}/lib:${pkgsUnfree.libglvnd}/lib:${pkgsUnfree.alsa-lib}/lib:${pkgsUnfree.at-spi2-core}/lib:${pkgsUnfree.at-spi2-atk}/lib";
        ldLibraryPath = "${libraryPath}:${pkgsUnfree.glib}/lib:${pkgsUnfree.dbus}/lib";
        pkgConfigPath = "${pkgsUnfree.glib}/lib/pkgconfig:${pkgsUnfree.pango}/lib/pkgconfig:${pkgsUnfree.atk}/lib/pkgconfig:${pkgsUnfree.gtk3}/lib/pkgconfig:${pkgsUnfree.webkitgtk_4_1}/lib/pkgconfig:${pkgsUnfree.cairo}/lib/pkgconfig:${pkgsUnfree.librsvg}/lib/pkgconfig:${pkgsUnfree.libappindicator}/lib/pkgconfig:${pkgsUnfree.freetype}/lib/pkgconfig:${pkgsUnfree.harfbuzz}/lib/pkgconfig:${pkgsUnfree.libpng}/lib/pkgconfig:${pkgsUnfree.libdrm}/lib/pkgconfig:${pkgsUnfree.mesa}/lib/pkgconfig:${pkgsUnfree.libglvnd}/lib/pkgconfig:${pkgsUnfree.libx11}/lib/pkgconfig:${pkgsUnfree.libxcb}/lib/pkgconfig:${pkgsUnfree.libxkbcommon}/lib/pkgconfig:${pkgsUnfree.alsa-lib}/lib/pkgconfig:${pkgsUnfree.at-spi2-core}/lib/pkgconfig:${pkgsUnfree.at-spi2-atk}/lib/pkgconfig:${pkgsUnfree.fontconfig}/lib/pkgconfig";
        # Build-only SDK composition: no emulator/system images (multi-GB,
        # only needed to *run* an emulator). Platforms/build-tools keep a
        # small superset around the Tauri template's compileSdk/build-tools
        # versions so AGP finds its exact versions in the read-only store.
        androidSdk = (pkgsUnfree.androidenv.composeAndroidPackages {
          includeEmulator = false;
          includeSystemImages = false;
          includeNDK = true;
          ndkVersions = [ "26.1.10909125" ];
          platformVersions = [ "35" "36" "37" ];
          buildToolsVersions = [ "35.0.0" "36.0.0" "37.0.0" ];
        }).androidsdk;
        # nixpkgs' androidsdk derivation lays the SDK root out under
        # libexec/android-sdk (bin/ wrappers live at the package top level).
        androidHome = "${androidSdk}/libexec/android-sdk";
        androidNdkHome = "${androidHome}/ndk/26.1.10909125";
        javaHome = "${pkgsUnfree.jdk}";
        release = builtins.fromJSON (builtins.readFile ./nix/release.json);
        hasPrebuilt = (builtins.hasAttr system release.hashes) && (release.hashes.${system} != "");
      in {
        packages =
          {
            rsvp-reader-src = pkgs.callPackage ./nix/package.nix {};
            rsvp-reader =
              if hasPrebuilt
              then self.packages.${system}.rsvp-reader-bin
              else self.packages.${system}.rsvp-reader-src;
            default = self.packages.${system}.rsvp-reader;
          }
          // pkgs.lib.optionalAttrs hasPrebuilt {
            rsvp-reader-bin = pkgs.callPackage ./nix/package-bin.nix {};
          };

        apps.default = {
          type = "app";
          program = "${self.packages.${system}.default}/bin/rsvp-reader";
          meta.description = "Cross-platform RSVP speed reader for Linux Wayland and Android";
        };

        devShells = {
          default = pkgsUnfree.mkShell {
            buildInputs = with pkgsUnfree; [
              nodejs
              rustc
              cargo
              # rustup is only the shim binary; the actual toolchain lives in
              # ~/.rustup (one-time setup, see shellHook). Needed because the
              # nixpkgs rustc ships no aarch64-linux-android stdlib, which
              # `tauri android build` requires. Works on NixOS via nix-ld.
              rustup
              pkg-config
              openssl
              webkitgtk_4_1
              gtk3
              gsettings-desktop-schemas
              libappindicator
              librsvg
              dbus
              glib
              pango
              atk
              cairo
              freetype
              harfbuzz
              libpng
              libjpeg
              zlib
              fontconfig
              libx11
              libxcb
              libxkbcommon
              libdrm
              mesa
              libglvnd
              alsa-lib
              at-spi2-core
              at-spi2-atk
              android-tools
              jdk
              gnumake
              gcc
              clang
              cmake
              unzip
              curl
              wget
              androidSdk
            ];

            shellHook = ''
              export XDG_DATA_DIRS="${pkgsUnfree.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgsUnfree.gsettings-desktop-schemas.name}:${pkgsUnfree.gtk3}/share/gsettings-schemas/${pkgsUnfree.gtk3.name}:$XDG_DATA_DIRS"
              export GSETTINGS_SCHEMA_DIR="${pkgsUnfree.gtk3}/share/gsettings-schemas/${pkgsUnfree.gtk3.name}/glib-2.0/schemas:${pkgsUnfree.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgsUnfree.gsettings-desktop-schemas.name}/glib-2.0/schemas:$GSETTINGS_SCHEMA_DIR"
              export PKG_CONFIG_PATH="${pkgConfigPath}"
              export OPENSSL_DIR="${pkgsUnfree.openssl.dev}/"
              export OPENSSL_LIB_DIR="${pkgsUnfree.openssl.dev}/lib"
              export OPENSSL_INCLUDE_DIR="${pkgsUnfree.openssl.dev}/include"
              export LIBRARY_PATH="${libraryPath}"
              export LD_LIBRARY_PATH="${ldLibraryPath}"
              export ANDROID_HOME="${androidHome}"
              export ANDROID_NDK_HOME="${androidNdkHome}"
              export JAVA_HOME="${javaHome}"
              export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/tools:$ANDROID_NDK_HOME:$PATH"
              export RUSTUP_TOOLCHAIN="stable"
              # One-time Android setup (re-run after ~/.rustup is wiped):
              #   rustup toolchain install stable --target aarch64-linux-android
              # Put the rustup toolchain first so `cargo`/`rustc` dispatch to
              # it (with the Android target) instead of the nixpkgs rustc,
              # which has no Android stdlib. The nixpkgs rustup package ships
              # no ~/.cargo/bin proxies, hence the toolchains/ glob.
              for rustup_bin in "$HOME"/.rustup/toolchains/stable-*/bin; do
                [ -d "$rustup_bin" ] && export PATH="$rustup_bin:$PATH"
              done
              export CARGO_TARGET_DIR="src-tauri/target"
              # PLAT-01: Hard floor tauri-bundler >= 2.10.0 (prevents GDK_BACKEND=x11 AppImage EGL_BAD_PARAMETER on AMD Mesa)
              export TAURI_BUNDLER_MIN_VERSION="2.10.0"
            '';
          };
        };
      }
    )
    // {
      nixosModules.default = import ./nix/nixos-module.nix self;
      homeManagerModules.default = import ./nix/hm-module.nix self;
    };
}
