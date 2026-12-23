#!/usr/bin/env bash
# One lane's Maestro flows on its OWN fresh simulator (qa-ios.yml): bash qa/run-lane.sh <lane> <out dir>
#   env APP (the .app), DEVICE (device type name), FLOW_TIMEOUT (s per flow, default 900),
#   LANE_BUDGET (s for the whole lane, default 4800: no retry starts when less than 300 s are left),
#   QA_FLOWS (optional, comma list of globs on the flow name without .yaml, e.g. "30-*,40-save": only those flows;
#   *-setup flows always run, the others need their data).
#   - simulator created, booted, app installed; optional qa/maestro/<lane>/prepare.sh first (env UDID, BUNDLE, DATA =
#     the app's data container): seed files…
#   - flows qa/maestro/<lane>/*.yaml in file-name order; *.dark.yaml in dark appearance, *.xxxl.yaml with the largest
#     Dynamic Type, others light / large. Each writes <out>/<flow>/ (Maestro 2 puts takeScreenshot files in
#     --test-output-dir) + its debug output; every PNG is also copied flat to <out>/png/.
#   - optional qa/maestro/<lane>/photos.sh before every retry: sample files a first run used up (e.g. a picked photo).
#   - a flow that fails is run ONCE more (output in <out>/<flow>/retry/): passing then → ⚠ "retry passed" (a warning
#     in summary.txt, the lane stays green); failing again → ❌. The screen at the first failure is kept (FAIL-*).
#   - a flow named *.soft.yaml may fail: a ⚠ warning in summary.txt, no retry, the lane stays green.
#   - maestro runs with qa/xcrun-shim first in PATH: `simctl openurl` capped at 40 s x 3 tries (log: <out>/openurl.log).
#   - optional qa/maestro/<lane>/check.sh last (env UDID, BUNDLE, DATA, OUT): the lane's own checks of what the app wrote.
#   - <out>/summary.txt: one line (+ warnings). The simulator is deleted afterwards (the next lane starts clean).
#   - Maestro's per-flow copy of the whole simulator log (device-simulator.log, 70–240 MB each — A001 r2) is deleted:
#     FAIL-applog.txt has the app's own lines.
# Exit 1 when a flow (also on its retry) / check failed or the app crashed.
# Every step that can hang (boot, prepare.sh, each flow, check.sh) runs capped by run_capped: its own process group,
# killed whole at the limit. (`perl alarm; exec maestro` only ended the maestro shell script: its java child and the
# `tee` pipe kept the job until GitHub cancelled it — run 48275818514.)
set -u

# run_capped <seconds> <log file> <command…>: output to the log (shown afterwards, no pipe that a leftover child can
# hold open); exit code of the command, or 142 when it was still running at the limit (TERM, then KILL, to the group).
# The process and all its descendants (pgrep -P), deepest first — collected BEFORE any kill (a killed parent's
# children are re-parented and could no longer be found).
tree_pids() {
  local c
  for c in $(pgrep -P "$1" 2>/dev/null); do tree_pids "$c"; done
  echo "$1"
}

run_capped() {
  local secs="$1" log="$2"; shift 2
  set -m
  "$@" > "$log" 2>&1 < /dev/null &
  local pid=$!
  set +m
  local waited=0 code
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$secs" ]; then
      local all
      all=$(tree_pids "$pid")
      kill -TERM -- "-$pid" 2>/dev/null
      kill -TERM $all 2>/dev/null
      sleep 10
      kill -KILL -- "-$pid" 2>/dev/null
      kill -KILL $all 2>/dev/null
      wait "$pid" 2>/dev/null
      cat "$log"
      echo "::error::timed out after $secs s: $*"
      return 142
    fi
    sleep 2
    waited=$((waited + 2))
  done
  wait "$pid"; code=$?
  cat "$log"
  return "$code"
}

# wanted <flow name>: in QA_FLOWS (or QA_FLOWS empty), or a *-setup flow.
wanted() {
  local g IFS=', ' hit=1
  [ -z "${QA_FLOWS:-}" ] && return 0
  case "$1" in *-setup|*-setup.*) return 0 ;; esac
  set -f  # the globs are matched against flow names, never expanded against files
  for g in $QA_FLOWS; do
    # shellcheck disable=SC2254
    case "$1" in $g) hit=0; break ;; esac
  done
  set +f
  return "$hit"
}

# run_flow <flow file> <name> <out dir>: one Maestro run, capped at FLOW_TIMEOUT s; exit code (142 = timed out).
run_flow() {
  local code
  mkdir -p "$3"
  run_capped "${FLOW_TIMEOUT:-900}" "$3/maestro.log" env PATH="$PWD/qa/xcrun-shim:$PATH" QA_SHIM_LOG="$OUT/openurl.log" maestro --device "$UDID" test --test-output-dir "$3" --debug-output "$3/debug" "$1"
  code=$?
  if [ "$code" = "142" ]; then
    echo "::error::$LANE: maestro flow timed out after ${FLOW_TIMEOUT:-900} s: $2"
    pkill -f "maestro.*--device $UDID" 2>/dev/null || true
  fi
  return "$code"
}

# fail_capture <out dir> <tag>: what is on screen right now (Maestro's own debug output has the failed step; a timeout
# has none): picture + the visible texts, small enough for the qa-ios-small artifact, + the app's own log lines.
fail_capture() {
  local d="$1" t="$2"
  xcrun simctl io "$UDID" screenshot "$d/$t-screen.png" >/dev/null 2>&1 || true
  run_capped 120 "$d/$t-hierarchy.json" maestro --device "$UDID" hierarchy >/dev/null 2>&1 || true
  python3 -I qa/hierarchy-texts.py "$d/$t-hierarchy.json" > "$d/$t-texts.txt" 2>&1 || true
  head -40 "$d/$t-texts.txt"
  # The app's own log lines of the last 3 minutes (JS console + native), small: device-simulator.log is 100+ MB.
  # Without the XCTest / xpc chatter of Maestro's driver (it filled all 400 lines in run 48515280981), plus the
  # document-picker and file-provider processes (the Files folder picker); 10 minutes, info + debug.
  run_capped 120 "$d/$t-applog.txt" xcrun simctl spawn "$UDID" log show --last 10m --info --debug --style compact --predicate "(process == \"$EXE\" AND NOT subsystem BEGINSWITH \"com.apple.dt\" AND NOT subsystem == \"com.apple.xpc\") OR process CONTAINS \"Document\" OR process == \"fileproviderd\"" >/dev/null 2>&1 || true
  tail -60 "$d/$t-applog.txt" | cut -c1-300
}

LANE="$1"; OUT="$2"; DIR="qa/maestro/$LANE"
# A checkout made on Windows may lose the executable bit of the shim (git core.filemode false): PATH lookup needs it.
chmod +x qa/xcrun-shim/xcrun 2>/dev/null || true
# qa/maestro/<lane>/device.txt: this lane's own device type (the start of its name is enough, e.g. "iPad Pro 13-inch").
[ -f "$DIR/device.txt" ] && DEVICE=$(head -1 "$DIR/device.txt" | tr -d '\r')
T_LANE0=$(date +%s)
left() { echo $(( ${LANE_BUDGET:-4800} - ($(date +%s) - T_LANE0) )); }
mkdir -p "$OUT/png"
BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")
EXE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Info.plist")
RUNTIME_ID=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['platform']=='iOS' and x['isAvailable']]; print(r[-1]['identifier'])")
# Device type: only types this runtime supports (iOS 26 dropped e.g. the 1st-gen iPhone SE that a bare "iPhone SE"
# prefix used to pick: `simctl create` failed and the lane never booted). Candidates in order: the lane's DEVICE, then
# "iPhone 16e" (smallest current iPhone), then "iPhone 16", then the runtime's last iPhone. A candidate that cannot be
# created or does not finish booting (after one shutdown + erase + boot retry) is dropped for the next one.
pick_type() {  # $1 = name or name prefix -> "identifier|name" of a type the runtime supports, or nothing
  N="$1" RT="$RUNTIME_ID" python3 -c "
import json,os,subprocess
ls=lambda k: json.loads(subprocess.check_output(['xcrun','simctl','list','-j',k]))[k]
types=ls('devicetypes'); n=os.environ['N']
rt=[r for r in ls('runtimes') if r['identifier']==os.environ['RT']][0]
ok={d['identifier'] for d in rt.get('supportedDeviceTypes',[])} or {d['identifier'] for d in types}
t=[x for x in types if x['identifier'] in ok]
d=[x for x in t if x['name']==n] or [x for x in t if x['name'].startswith(n)]
print(d[-1]['identifier']+'|'+d[-1]['name'] if d else '')"
}
booted() {  # $1 = UDID; 600 s bootstatus, then shutdown + erase + boot + 600 s more
  xcrun simctl boot "$1" 2>/dev/null || true
  run_capped 600 "$OUT/boot.log" xcrun simctl bootstatus "$1" -b && return 0
  echo "::warning::$LANE: bootstatus did not finish on $2 - shutdown + erase + boot again"
  xcrun simctl shutdown "$1" 2>/dev/null || true
  xcrun simctl erase "$1" 2>/dev/null || true
  xcrun simctl boot "$1" 2>/dev/null || true
  run_capped 600 "$OUT/boot2.log" xcrun simctl bootstatus "$1" -b
}
# Only this lane's simulator runs (a previous lane's leftovers would slow this one down).
xcrun simctl shutdown all 2>/dev/null || true
WANT="${DEVICE:-iPhone 16}"; UDID=""; TYPE_NAME=""
for CAND in "$WANT" "iPhone 16e" "iPhone 16" "iPhone"; do
  PT=$(pick_type "$CAND"); [ -z "$PT" ] && { echo "$LANE: no device type for '$CAND' on $RUNTIME_ID"; continue; }
  TYPE="${PT%%|*}"; TYPE_NAME="${PT#*|}"
  echo "$LANE: device type $TYPE_NAME ($TYPE), runtime $RUNTIME_ID" | tee -a "$OUT/device.txt"
  UDID=$(xcrun simctl create "qa-$LANE" "$TYPE" "$RUNTIME_ID" 2>>"$OUT/boot.log") || UDID=""
  [ -z "$UDID" ] && { echo "::warning::$LANE: could not create $TYPE_NAME"; continue; }
  booted "$UDID" "$TYPE_NAME" && break
  echo "::warning::$LANE: $TYPE_NAME did not boot - trying the next device type"
  xcrun simctl shutdown "$UDID" 2>/dev/null || true; xcrun simctl delete "$UDID" 2>/dev/null || true; UDID=""
done
[ -z "$UDID" ] && { echo "::error::$LANE: no simulator could be created and booted"; exit 1; }
case "$TYPE_NAME" in "$WANT"*) ;; *) echo "::warning::$LANE: ran on $TYPE_NAME, not $WANT"; echo "ran on $TYPE_NAME, not $WANT" >> "$OUT/warnings.txt";; esac
run_capped 300 "$OUT/install.log" xcrun simctl install "$UDID" "$APP" || { echo "::error::$LANE: install failed"; xcrun simctl delete "$UDID"; exit 1; }
DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)
# `simctl openurl` without the "Open in …?" question for the app's own scheme (the flows still answer it when it comes).
SCHEME=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes:0' "$APP/Info.plist" 2>/dev/null || true)
[ -n "$SCHEME" ] && run_capped 60 "$OUT/scheme.log" xcrun simctl spawn "$UDID" defaults write com.apple.launchservices.schemeapproval "com.apple.CoreSimulator.CoreSimulatorBridge-->$SCHEME" -string "$BUNDLE" || true
{ echo "Files app installed: $(xcrun simctl listapps "$UDID" 2>/dev/null | grep -c com.apple.DocumentsApp)"; xcrun simctl list runtimes | grep -i ios | tail -1; cat "$OUT/device.txt"; } > "$OUT/env.txt" 2>&1 || true
START=$(date +%s)
FAILS=0; RETRIED=0; RAN=0
if [ -f "$DIR/prepare.sh" ]; then
  # 420 s: room for a slow seed (many sample files).
  run_capped 420 "$OUT/prepare.log" env UDID="$UDID" BUNDLE="$BUNDLE" DATA="$DATA" bash "$DIR/prepare.sh"     || { FAILS=$((FAILS+1)); echo "::error::$LANE prepare.sh failed"; }
  # Warnings (::warning:: lines) do not fail the lane; they go to summary.txt.
  grep -h '::warning::' "$OUT/prepare.log" | sed 's/^.*::warning:://' >> "$OUT/warnings.txt" || true
fi
for FLOW in $(ls "$DIR"/*.yaml | sort); do
  NAME=$(basename "$FLOW" .yaml)
  if ! wanted "$NAME"; then echo "$LANE: $NAME skipped (QA_FLOWS=$QA_FLOWS)"; continue; fi
  RAN=$((RAN+1))
  # <flow>.pre.sh: set the app's data up for this flow (env UDID, BUNDLE, DATA); a failure fails the flow.
  DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null || echo "$DATA")
  PRE="$DIR/$NAME.pre.sh"
  if [ -f "$PRE" ]; then
    run_capped 120 "$OUT/$NAME.pre.log" env UDID="$UDID" BUNDLE="$BUNDLE" DATA="$DATA" bash "$PRE" || { FAILS=$((FAILS+1)); echo "::error::$LANE: $NAME.pre.sh failed"; continue; }
  fi
  case "$NAME" in *.dark) LOOK=dark; SIZE=large ;; *.xxxl) LOOK=light; SIZE=accessibility-extra-extra-extra-large ;; *) LOOK=light; SIZE=large ;; esac
  xcrun simctl ui "$UDID" appearance "$LOOK"; xcrun simctl ui "$UDID" content_size "$SIZE"
  echo "::group::$LANE · maestro $NAME ($LOOK, $SIZE)"
  # Each flow is capped (FLOW_TIMEOUT s): a stuck XCTest driver must not hold the macOS runner until the job limit.
  run_flow "$FLOW" "$NAME" "$OUT/$NAME"
  CODE=$?
  echo "::endgroup::"
  # *.measure: the positions on the last screen are the result (MEASURE-texts.txt: every visible text and id with its frame).
  if [ "$CODE" = "0" ]; then case "$NAME" in *.measure*) fail_capture "$OUT/$NAME" MEASURE >/dev/null ;; esac; continue; fi
  case "$NAME" in
    *.soft|*.soft.*)
      # A known limit of the simulator (e.g. the Files folder picker never shows): only a warning, no retry.
      echo "::warning::$LANE: soft flow failed: $NAME (exit $CODE)"
      echo "⚠ soft flow failed: $NAME (simulator limit?, see $NAME/FAIL-*)" >> "$OUT/warnings.txt"
      fail_capture "$OUT/$NAME" FAIL
      continue ;;
  esac
  echo "::warning::$LANE: maestro flow failed: $NAME (exit $CODE) — the screen is kept, running it once more"
  fail_capture "$OUT/$NAME" FAIL
  if [ "$(left)" -lt 300 ]; then
    FAILS=$((FAILS+1)); echo "::error::$LANE: maestro flow failed: $NAME (no time left to retry)"
    continue
  fi
  # a late system "Open in …?" prompt stays over the app after the failed run: cancel it first (best effort)
  run_capped 90 "$OUT/$NAME.dismiss.log" env PATH="$PWD/qa/xcrun-shim:$PATH" maestro --device "$UDID" test "$PWD/qa/helpers/dismiss-open-dialog.yaml" || true
  [ -f "$DIR/photos.sh" ] && run_capped 60 "$OUT/$NAME.photos.log" env DATA="$DATA" bash "$DIR/photos.sh"
  echo "::group::$LANE · maestro $NAME (retry)"
  run_flow "$FLOW" "$NAME" "$OUT/$NAME/retry"
  CODE=$?
  echo "::endgroup::"
  if [ "$CODE" = "0" ]; then
    RETRIED=$((RETRIED+1))
    echo "⚠ retry passed: $NAME (first run failed, see $NAME/FAIL-*)" >> "$OUT/warnings.txt"
  else
    FAILS=$((FAILS+1)); echo "::error::$LANE: maestro flow failed twice: $NAME"
    fail_capture "$OUT/$NAME/retry" FAIL
  fi
done
xcrun simctl ui "$UDID" appearance light; xcrun simctl ui "$UDID" content_size large
# A flow with clearState reinstalls the app: its data container is a new folder — look it up again.
DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null || echo "$DATA")
if [ -f "$DIR/check.sh" ]; then
  run_capped 300 "$OUT/check.log" env UDID="$UDID" BUNDLE="$BUNDLE" DATA="$DATA" OUT="$OUT" QA_FLOWS="${QA_FLOWS:-}" bash "$DIR/check.sh"     || { FAILS=$((FAILS+1)); echo "::error::$LANE check.sh failed"; }
fi
# Maestro's copy of the whole simulator log, per flow (70–240 MB each): never in the artifacts.
find "$OUT" -name 'device-simulator.log' -delete 2>/dev/null || true
find "$OUT" -name '*.png' -not -path "$OUT/png/*" -exec cp {} "$OUT/png/" \;
ls "$OUT/png" > "$OUT/png-list.txt"
RUNNING=$(xcrun simctl spawn "$UDID" launchctl list | grep -c "UIKitApplication:$BUNDLE")
CRASHES=$(find ~/Library/Logs/DiagnosticReports -newermt "@$START" \( -name '*.ips' -o -name '*.crash' \) 2>/dev/null | xargs -r grep -l "$BUNDLE" 2>/dev/null | tee "$OUT/crash-reports.txt" | wc -l | tr -d ' ')
WARNS=$( [ -f "$OUT/warnings.txt" ] && wc -l < "$OUT/warnings.txt" | tr -d ' ' || echo 0)
echo "$LANE: flows run $RAN · failed $FAILS · retry passed $RETRIED · app running $RUNNING · crash reports $CRASHES · screenshots $(wc -l < "$OUT/png-list.txt" | tr -d ' ') · warnings $WARNS" | tee "$OUT/summary.txt"
[ "$WARNS" != "0" ] && sed "s/^/  warning: /" "$OUT/warnings.txt" | tee -a "$OUT/summary.txt"
xcrun simctl shutdown "$UDID" || true
# Maestro's iOS driver runs `xcodebuild test-without-building` for this device on the host: end whatever still names it.
pkill -f "$UDID" 2>/dev/null || true
xcrun simctl delete "$UDID" || true
if [ "$CRASHES" != "0" ]; then echo "::error::the app crashed during the $LANE flows"; exit 1; fi
[ "$FAILS" = "0" ]
