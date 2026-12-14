#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "Usage: $0 /path/to/obsidian-vault [--link]" >&2
  exit 1
fi

VAULT_DIR="$1"
MODE="${2:-copy}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_SRC="$REPO_ROOT/packages/obsidian-plugin"
MANIFEST_PATH="$PLUGIN_SRC/manifest.json"

for req in "$PLUGIN_SRC/main.js" "$MANIFEST_PATH" "$PLUGIN_SRC/styles.css"; do
  if [ ! -f "$req" ]; then
    echo "Missing built file: $req (build the Obsidian plugin first)" >&2
    exit 1
  fi
done

if [ ! -d "$VAULT_DIR/.obsidian" ]; then
  echo "Not an Obsidian vault (missing .obsidian directory): $VAULT_DIR" >&2
  exit 1
fi

PLUGIN_ID="$(node -e "const fs = require('fs'); const m = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')); if (!m.id) process.exit(1); console.log(m.id);" "$MANIFEST_PATH")"
DEST_DIR="$VAULT_DIR/.obsidian/plugins/$PLUGIN_ID"

mkdir -p "$DEST_DIR"

if [ "$MODE" = "--link" ]; then
  for file in main.js manifest.json styles.css; do
    ln -sf "$PLUGIN_SRC/$file" "$DEST_DIR/$file"
  done
  echo "Linked $PLUGIN_ID into $DEST_DIR"
else
  for file in main.js manifest.json styles.css; do
    cp -f "$PLUGIN_SRC/$file" "$DEST_DIR/$file"
  done
  echo "Copied $PLUGIN_ID into $DEST_DIR"
fi
