#!/usr/bin/env bash
# Download the public data used to build the character database.
# Run from the project root: bash scripts/fetch-data.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p cache
cd cache

UCD="https://www.unicode.org/Public/UCD/latest/ucd"
echo "Downloading Unicode Character Database (latest) ..."
curl -fL --retry 3 -o Unihan.zip "$UCD/Unihan.zip"
curl -fL --retry 3 -o Blocks.txt "$UCD/Blocks.txt"
curl -fL --retry 3 -o UnicodeData.txt "$UCD/UnicodeData.txt"
curl -fL --retry 3 -o CJKRadicals.txt "$UCD/CJKRadicals.txt"
unzip -o -q Unihan.zip Unihan_IRGSources.txt Unihan_Variants.txt

echo "Downloading CHISE/cjkvi IDS snapshot ..."
curl -fL --retry 3 -o ids.txt https://raw.githubusercontent.com/cjkvi/cjkvi-ids/master/ids.txt

echo "Done. Now run: node scripts/build-data.mjs"
