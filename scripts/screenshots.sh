#!/usr/bin/env sh
# Renders the placeholder listing screenshots from scripts/screenshots/mock.html with headless Chrome.
# Usage: scripts/screenshots.sh [chrome binary]
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
chrome=${1:-${CHROME:-google-chrome}}
page="file://$root/scripts/screenshots/mock.html"
for spec in activity:1240 settings:1250; do
  view=${spec%%:*}
  height=${spec#*:}
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1.25 \
    --window-size=1600,"$height" --allow-file-access-from-files \
    --screenshot="$root/assets/screenshot-$view.png" "$page?view=$view" 2>/dev/null
  echo "wrote assets/screenshot-$view.png"
done
