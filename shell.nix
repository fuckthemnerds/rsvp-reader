{ pkgs ? import <nixpkgs> {} }:
pkgs.mkShell {
  name = "rsvp-reader-dev";
  buildInputs = with pkgs; [
    rustc
    cargo
    pkg-config
    openssl
    webkitgtk_4_1
    gtk4
    libappindicator
    librsvg
    make
    gcc
    clang
  ];
  shellHook = ''
    export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
    export PATH="$CARGO_HOME/bin:$PATH"
    echo "hello from shellHook"
  '';
}
