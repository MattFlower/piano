#!/bin/zsh
# Xcode build step: build the web app and copy it into the iPad app bundle as WebApp/.
# Set SKIP_WEB_BUILD=1 to copy the existing web/dist without rebuilding.
set -euo pipefail

WEB="$SRCROOT/../web"
DEST="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/WebApp"

# Xcode runs scripts with a minimal PATH; find node the way a terminal would.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -s "$HOME/.nvm/nvm.sh" ]] && ! command -v npm >/dev/null; then
  source "$HOME/.nvm/nvm.sh"
fi

if [[ "${SKIP_WEB_BUILD:-0}" != "1" ]]; then
  if ! command -v npm >/dev/null; then
    echo "error: npm not found. Install Node.js, or build web/ yourself and set SKIP_WEB_BUILD=1."
    exit 1
  fi
  cd "$WEB"
  [[ -d node_modules ]] || npm install
  npm run build
fi

if [[ ! -f "$WEB/dist/index.html" ]]; then
  echo "error: $WEB/dist/index.html is missing. Run 'npm run build' in web/."
  exit 1
fi

mkdir -p "$DEST"
rsync -a --delete "$WEB/dist/" "$DEST/"
echo "Copied web app into $DEST"
