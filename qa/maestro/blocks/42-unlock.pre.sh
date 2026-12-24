#!/usr/bin/env bash
# A matching face again: the waiting / next Face ID prompt opens the app.
bash "$(dirname "$0")/faceid.sh" match-loop 180
