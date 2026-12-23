#!/usr/bin/env bash
# A few-MB copy of the QA evidence for slow downloads (artifact qa-ios-small-<run>): bash qa/small-evidence.sh <out> <small>
#   - every summary.txt / prepare.log / check.log / crash-reports.txt, the last 80 lines of each flow's maestro.log
#   - FAIL-texts.txt (screen texts at the failure, see run-lane.sh), the last 400 lines of FAIL-applog.txt
#   - every PNG (screenshots, the failed step's debug screenshot) as a JPEG of at most 480 px, quality 60
# Paths keep the lane / flow: <small>/<lane>/<flow>/<name>.jpg. Never fails the job.
set -u
SRC="$1"
mkdir -p "$2"; DST="$(cd "$2" && pwd)"
cd "$SRC" || exit 0
find . -type f \( -name 'summary.txt' -o -name 'prepare.log' -o -name 'check.log' -o -name 'crash-reports.txt' -o -name 'FAIL-texts.txt' -o -name 'MEASURE-texts.txt' -o -name '*.heic' -o -name '*.pre.log' -o -name 'env.txt' -o -name 'openurl.log' -o -name 'mp4info.txt' -o -name '*-selftest.json' \) | while read -r f; do
  mkdir -p "$DST/$(dirname "$f")"; cp "$f" "$DST/$f"
done
find . -type f -name 'FAIL-applog.txt' | while read -r f; do
  mkdir -p "$DST/$(dirname "$f")"; tail -400 "$f" > "$DST/$f"
done
find . -type f -name 'maestro.log' -not -path '*/debug/*' | while read -r f; do
  mkdir -p "$DST/$(dirname "$f")"; tail -80 "$f" > "$DST/$f"
done
# One copy per picture: skip the flat png/ folders (copies of the flow folders' files).
find . -type f -name '*.png' -not -path '*/png/*' | while read -r f; do
  d="$DST/$(dirname "$f" | sed -E 's#/[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}(/[^/]+)?##')"
  mkdir -p "$d"
  sips -Z 480 -s format jpeg -s formatOptions 60 "$f" --out "$d/$(basename "$f" .png).jpg" >/dev/null 2>&1 || true
done
du -sh "$DST" 2>/dev/null || true
exit 0
