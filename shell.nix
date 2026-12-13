# Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
# SPDX-License-Identifier: GPL-2.0-or-later
{ pkgs ? import <nixpkgs> {} }:
pkgs.mkShell {
  name = "rsvp-reader-dev";
  buildInputs = with pkgs; [
    nodejs
    rustc
    cargo
    pkg-config
    openssl
    webkitgtk_4_1
    gtk3
    dbus
    glib
    cairo
    pango
    atk
    libappindicator
    librsvg
    gsettings-desktop-schemas
    gnumake
    gcc
    clang
  ];
  shellHook = ''
    export CARGO_HOME="''${CARGO_HOME:-$HOME/.cargo}"
    export PATH="$CARGO_HOME/bin:$PATH"
    export XDG_DATA_DIRS="${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}:$XDG_DATA_DIRS"
    export GSETTINGS_SCHEMA_DIR="${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}/glib-2.0/schemas:${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}/glib-2.0/schemas:$GSETTINGS_SCHEMA_DIR"
  '';
}
