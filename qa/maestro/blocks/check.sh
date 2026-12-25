#!/usr/bin/env bash
# blocks lane, last step (env UDID, BUNDLE, DATA, OUT): the export the flows left in the app's cache (ST-EX-13, ST-EX-15).
#   - the file name: Starter-notes-YYYY-MM-DD-HHmm.pdf (never user text, never ".pdf.pdf");
#   - a copy + page 1 as a PNG in the evidence (<OUT>/export/, <OUT>/png/export-pdf-page1.png) to look at the margins.
# Also ends the Face ID match loop of the lock flows.
set -u
bash "$(dirname "$0")/faceid.sh" stop >/dev/null 2>&1 || true
# A re-run of some flows only (QA_FLOWS, e.g. "40-*,41-*,42-*"): no export was made unless 30-* ran.
if [ -n "${QA_FLOWS:-}" ] && ! echo ",$QA_FLOWS," | grep -Eq ',(30|3\*|\*)'; then echo "blocks: export flows not asked (QA_FLOWS=$QA_FLOWS) - no export check"; exit 0; fi
mkdir -p "$OUT/export" "$OUT/png"
DIR=$(find "$DATA/Library/Caches" -type d -name export 2>/dev/null | head -1)
[ -z "$DIR" ] && { echo "::error::blocks: no export folder in the app's cache"; exit 1; }
ls -la "$DIR" | tee "$OUT/export/files.txt"
BAD=0; PDF=""
for f in "$DIR"/*; do
  [ -f "$f" ] || continue
  n=$(basename "$f")
  cp "$f" "$OUT/export/"
  if ! echo "$n" | grep -Eq '^Starter-notes-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}( \([0-9]+\))?\.(pdf|csv)$'; then
    echo "::error::blocks: export file name '$n' is not Starter-notes-YYYY-MM-DD-HHmm.pdf|csv"; BAD=1
  fi
  case "$n" in *.pdf) PDF="$f" ;; esac
done
[ -z "$PDF" ] && { echo "::error::blocks: no PDF left in the export cache"; exit 1; }
# Page 1 as an image (sips renders the first page of a PDF) + the page size / count for the record.
sips -s format png "$PDF" --out "$OUT/png/export-pdf-page1.png" >/dev/null 2>&1 || echo "::warning::blocks: sips could not render the PDF"
mdls -name kMDItemNumberOfPages -name kMDItemPageWidth -name kMDItemPageHeight "$PDF" 2>/dev/null | tee "$OUT/export/pdf-info.txt"
head -c 8 "$PDF" | grep -q '%PDF' || { echo "::error::blocks: the PDF does not start with %PDF"; BAD=1; }
exit $BAD
