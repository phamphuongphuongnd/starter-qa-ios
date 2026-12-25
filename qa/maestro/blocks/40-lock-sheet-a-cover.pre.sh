#!/usr/bin/env bash
# STARTER B-LK-03: every Face ID prompt from here on gets a face that does not match → the prompt offers Cancel, and after
# Cancel the app's own tree (lock screen, or the sheet if the lock failed to come up) is readable.
bash "$(dirname "$0")/faceid.sh" nomatch-loop 240
