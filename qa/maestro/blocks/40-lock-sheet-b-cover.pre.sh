#!/usr/bin/env bash
# STARTER B-LK-03 (2/3): the app (sheet open, 40-lock-sheet-a-open) goes to the background — another app in front, the way
# Home does it, from the host (Maestro's `pressKey: home` hung, run 51745658953). On a retry this runs again: locked
# already, going out and back keeps it locked, the flow then checks the same screen.
# From here every Face ID prompt gets a face that does not match → the prompt offers Cancel, and after Cancel the app's
# own tree (the lock screen, or the sheet if the lock failed to come up) is readable.
set -u
xcrun simctl launch "$UDID" com.apple.Preferences >/dev/null || exit 1
sleep 3
echo "app sent to the background (Settings in front)"
bash "$(dirname "$0")/faceid.sh" nomatch-loop 240
