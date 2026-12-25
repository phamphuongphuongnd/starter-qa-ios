#!/usr/bin/env bash
# A matching face again: Unlock opens the app.
bash "$(dirname "$0")/faceid.sh" match-loop 180
