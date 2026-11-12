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
    gnumake
    gcc
    clang
  ];
  shellHook = ''
    export CARGO_HOME="''${CARGO_HOME:-$HOME/.cargo}"
    export PATH="$CARGO_HOME/bin:$PATH"
  '';
}
