#!/bin/zsh
# Build Nebula from this checkout and install it as a normal Mac app.
#   npm run install:mac
# Installs to ~/Applications/Nebula.app (no admin password needed). The build
# is unsigned, which is fine for an app you build and run on your own Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ Installing dependencies"
npm ci --no-audit --no-fund
echo "→ Building Nebula.app"
npm run dist

ARCH=$(uname -m)
APP=$(ls -d dist/mac-${ARCH/x86_64/x64}/Nebula.app dist/mac*/Nebula.app 2>/dev/null | head -1)
if [[ -z "$APP" ]]; then echo "Build finished but Nebula.app was not found under dist/" >&2; exit 1; fi

DEST="$HOME/Applications"
mkdir -p "$DEST"
if [[ -d "$DEST/Nebula.app" ]]; then
  # Move the previous build to the Trash (recoverable there) instead of
  # leaving a "Nebula (previous …)" copy next to the new one on every install.
  mkdir -p "$HOME/.Trash"
  mv "$DEST/Nebula.app" "$HOME/.Trash/Nebula (previous $(date +%Y%m%d-%H%M%S)).app"
fi
cp -R "$APP" "$DEST/"
echo "✓ Installed $DEST/Nebula.app — open it from Launchpad or Spotlight"
