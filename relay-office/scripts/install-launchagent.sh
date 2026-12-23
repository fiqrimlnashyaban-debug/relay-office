#!/bin/zsh
# Memasang LaunchAgent supaya server office menyala sendiri saat login (dan hidup lagi bila crash).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
P="$(dirname "$NODE"):$(dirname "$(command -v claude)"):/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
DST="$HOME/Library/LaunchAgents/local.new-claude-office.plist"
mkdir -p "$ROOT/.runtime" "$HOME/Library/LaunchAgents"
sed -e "s#__NODE__#$NODE#g" -e "s#__ROOT__#$ROOT#g" -e "s#__PATH__#$P#g" "$ROOT/scripts/office-launchagent.plist.tpl" > "$DST"
launchctl bootout "gui/$(id -u)/local.new-claude-office" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DST"
echo "LaunchAgent terpasang: $DST"
