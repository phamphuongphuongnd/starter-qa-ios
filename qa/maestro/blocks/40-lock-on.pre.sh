#!/usr/bin/env bash
# Face ID enrolled + every prompt answered with a match while App lock is turned on (ST-LK-15).
set -e
D="$(dirname "$0")"
bash "$D/faceid.sh" enroll
bash "$D/faceid.sh" match-loop 240
