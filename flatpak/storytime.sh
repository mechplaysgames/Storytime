#!/bin/sh
# Starts Storytime inside the Flatpak.
# The library lives in ~/.local/share/storytime, the same folder the AppImages use,
# so installing from Flathub shows the library you already have.
export STORYTIME_DATA_DIR="$HOME/.local/share/storytime"
# Electron's temporary files go inside the sandbox's own runtime folder
export TMPDIR="$XDG_RUNTIME_DIR/app/$FLATPAK_ID"
exec zypak-wrapper /app/storytime/storytime "$@"
