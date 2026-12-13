# Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
# SPDX-License-Identifier: GPL-2.0-or-later
self: {
  config,
  lib,
  pkgs,
  ...
}: let
  cfg = config.programs.rsvp-reader;
in {
  options.programs.rsvp-reader = {
    enable = lib.mkEnableOption "RSVP Reader desktop speed reader";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      defaultText = lib.literalExpression "inputs.rsvp-reader.packages.\${pkgs.stdenv.hostPlatform.system}.default";
      description = "The rsvp-reader package to install.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [cfg.package];
  };
}
