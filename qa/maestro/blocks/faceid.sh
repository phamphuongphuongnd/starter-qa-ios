#!/usr/bin/env bash
# Simulated Face ID for the App lock flows (ST-LK-15) — the BiometricKit notifications that applesimutils / Detox use:
#   bash faceid.sh enroll          → the simulator has an enrolled face (LocalAuthentication: BIOMETRIC_STRONG)
#   bash faceid.sh match-loop N    → in the background, answer every Face ID prompt with a matching face for N s
#   bash faceid.sh nomatch-loop N  → the same with a face that does not match (the prompt then offers Cancel)
#   bash faceid.sh stop            → end the loop (prompts then wait, as for a person who looks away)
# env UDID. Not a flow (only *.yaml are flows); called by the 4x-*.pre.sh files.
set -u
case "${1:-}" in
  enroll)
    xcrun simctl spawn "$UDID" notifyutil -s com.apple.BiometricKit.enrollmentChanged '1'
    xcrun simctl spawn "$UDID" notifyutil -p com.apple.BiometricKit.enrollmentChanged ;;
  match-loop|nomatch-loop)
    pkill -f "qa-faceid-loop" 2>/dev/null || true
    FACE=match; [ "$1" = nomatch-loop ] && FACE=nomatch
    # Detached (nohup, output to /dev/null): run-lane.sh waits for this pre.sh only, not for the loop.
    nohup bash -c "exec -a qa-faceid-loop bash -c 'for i in \$(seq 1 $(( ${2:-120} / 2 ))); do xcrun simctl spawn $UDID notifyutil -p com.apple.BiometricKit_Sim.pearl.$FACE; sleep 2; done'" >/dev/null 2>&1 &
    echo "face $FACE loop started (${2:-120} s)" ;;
  stop)
    pkill -f "qa-faceid-loop" 2>/dev/null || true
    echo "face match loop stopped" ;;
  *) echo "usage: faceid.sh enroll | match-loop <seconds> | nomatch-loop <seconds> | stop" >&2; exit 2 ;;
esac
