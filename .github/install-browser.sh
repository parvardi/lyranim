#!/usr/bin/env bash
set -euo pipefail

# Use only the hosted Ubuntu 24.04 archive for this install. Runner images
# also register third-party feeds that Chromium and TeX do not need.
source_file=/etc/apt/sources.list.d/ubuntu.sources
if [[ ! -s "$source_file" ]]; then
  source_file=/etc/apt/sources.list
fi
apt=(sudo apt-get -o "Dir::Etc::SourceList=$source_file" -o Dir::Etc::SourceParts=- -o Acquire::Retries=3)
"${apt[@]}" update

# Playwright's Ubuntu 24.04 Chromium dependencies, fonts and any extra
# export tools supplied by the caller. Leave the runner's apt config intact.
"${apt[@]}" install -y --no-install-recommends \
  xvfb fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 \
  xfonts-cyrillic xfonts-scalable fonts-liberation fonts-ipafont-gothic \
  fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
  libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 \
  libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 \
  libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 \
  libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 "$@"
./node_modules/.bin/playwright install chromium
