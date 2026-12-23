#!/bin/zsh
launchctl bootout "gui/$(id -u)/local.new-claude-office" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/local.new-claude-office.plist"
echo "LaunchAgent New Claude Office dilepas."
