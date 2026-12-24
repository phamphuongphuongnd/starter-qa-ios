#!/bin/bash
# Starter — Step 6 iOS store configuration, checked in the BUILT simulator .app (so a cached app is checked too).
# usage: qa/check-store-config.sh <path/to/App.app> [ios-project-dir]
# STARTER: the app's own permission strings (PURPOSE below) and background modes (BG_MODES) — the same lists as
# plugins/__tests__/iosStoreConfig.test.js.
# Writes out/store-config.txt (+ out/PrivacyInfo.xml, out/imports.txt). Exit 1 when something is wrong.
# No Mac signing needed: it only reads plists and runs nm / strings on the executable.
APP="$1"; IOSDIR="${2:-}"
PL="$APP/Info.plist"; PM="$APP/PrivacyInfo.xcprivacy"
mkdir -p out; R=out/store-config.txt; : > "$R"; FAIL=0
say()  { echo "$1" | tee -a "$R"; }
bad()  { echo "::error::$1"; say "FAIL $1"; FAIL=1; }
warn() { echo "::warning::$1"; say "WARN $1"; }
pb()   { /usr/libexec/PlistBuddy -c "Print :$1" "$2" 2>/dev/null; }

[ -d "$APP" ] || { echo "::error::no .app at '$APP'"; exit 1; }

say "== App"
say "bundle id      = $(pb CFBundleIdentifier "$PL")"
say "version/build  = $(pb CFBundleShortVersionString "$PL") ($(pb CFBundleVersion "$PL"))"
[ "$(pb CFBundleShortVersionString "$PL")" = "1.0.0" ] || bad "CFBundleShortVersionString is not 1.0.0"
[ "$(pb CFBundleVersion "$PL")" = "1" ] || bad "CFBundleVersion (build number) is not 1"
say "MinimumOSVersion = $(pb MinimumOSVersion "$PL")"
say "UIDeviceFamily   = $(pb UIDeviceFamily "$PL" | tr -d '\n ')"
say "orientations     = $(pb UISupportedInterfaceOrientations "$PL" | tr -d '\n ')"
say "orientations~ipad= $(pb UISupportedInterfaceOrientations~ipad "$PL" | tr -d '\n ')"
say "UIRequiresFullScreen = $(pb UIRequiresFullScreen "$PL")"
say "URL schemes      = $(pb CFBundleURLTypes "$PL" | grep -v 'Dict\|Array\|}\|)' | tr -d ' ' | tr '\n' ' ')"

# Honest "not used" strings: expo-image-picker's binary references the camera and the photo library (ITMS-90683),
# the app asks for neither (system picker). App lock block (plugins/withAppLock.js): the app's own Face ID purpose —
# on: "…uses Face ID to unlock the app…", off: "…does not use Face ID".
KEYS="NSCameraUsageDescription NSFaceIDUsageDescription NSPhotoLibraryUsageDescription"
# expo-background-task (weekly backup): BGTaskScheduler processing + background fetch, nothing else.
BG_MODES="fetch processing"
say "== Info.plist: permission strings (only the honest 'not used' ones)"
purpose() { # <key> <phrase the string must contain>
  local V; V=$(pb "$1" "$PL")
  if [ -z "$V" ]; then bad "$1 missing"; return; fi
  say "$1 = $V"
  echo "$V" | grep -qi "$2" || bad "$1 must say: $2"
}
purpose NSCameraUsageDescription 'does not use the camera'
purpose NSPhotoLibraryUsageDescription 'does not read your photo library'
purpose NSFaceIDUsageDescription 'Face ID'
FACE=$(pb NSFaceIDUsageDescription "$PL")
echo "$FACE" | grep -q 'PRODUCT_NAME' && bad "NSFaceIDUsageDescription is the library default (\$(PRODUCT_NAME)…), not the app's own"
ALLUSAGE=$(/usr/libexec/PlistBuddy -c "Print" "$PL" | grep -o 'NS[A-Za-z]*UsageDescription' | sort -u | tr '\n' ' ')
say "all *UsageDescription keys = $ALLUSAGE"
for k in $ALLUSAGE; do
  case " $KEYS " in *" $k "*) ;; *) bad "unexpected permission string $k" ;; esac
done
for k in NSLocationWhenInUseUsageDescription NSLocationAlwaysUsageDescription NSLocationAlwaysAndWhenInUseUsageDescription NSUserTrackingUsageDescription NSContactsUsageDescription NSMotionUsageDescription NSLocalNetworkUsageDescription NSBonjourServices; do
  if pb "$k" "$PL" >/dev/null; then bad "$k present"; else say "$k: absent"; fi
done
MODES=$(pb UIBackgroundModes "$PL" | grep -v 'Array\|}' | tr -d ' ' | sort | tr '\n' ' ' | sed 's/ *$//')
say "UIBackgroundModes = ${MODES:-<absent>}"
[ "$MODES" = "$BG_MODES" ] || bad "UIBackgroundModes is '$MODES', expected '$BG_MODES'"
say "BGTaskSchedulerPermittedIdentifiers = $(pb BGTaskSchedulerPermittedIdentifiers "$PL" | grep -v 'Array\|}' | tr -d ' ' | tr '\n' ' ')"

# Notifications block: local reminders only — no push, so no aps-environment entitlement (plugins/withNotifications.js).
# A simulator build is not signed: the entitlements are read from the project (2nd argument) when given.
if [ -n "$IOSDIR" ]; then
  ENT=$(find "$IOSDIR" -maxdepth 3 -name '*.entitlements' -not -path '*/Pods/*' 2>/dev/null)
  say "entitlements files = ${ENT:-<none>}"
  for e in $ENT; do
    if /usr/libexec/PlistBuddy -c 'Print :aps-environment' "$e" >/dev/null 2>&1; then bad "aps-environment in $e (push not used)"; else say "aps-environment: absent ($(basename "$e"))"; fi
  done
fi

say "== Info.plist: ATS / encryption"
A=$(pb NSAppTransportSecurity:NSAllowsArbitraryLoads "$PL"); say "NSAllowsArbitraryLoads = ${A:-<absent>}"
[ "$A" = "true" ] && bad "NSAllowsArbitraryLoads is true"
pb NSAppTransportSecurity:NSExceptionDomains "$PL" >/dev/null && bad "NSExceptionDomains present"
E=$(pb ITSAppUsesNonExemptEncryption "$PL"); say "ITSAppUsesNonExemptEncryption = ${E:-<absent>}"
[ "$E" = "false" ] || bad "ITSAppUsesNonExemptEncryption is not false"

say "== PrivacyInfo.xcprivacy (app root)"
DECLARED=""
if [ -f "$PM" ]; then
  plutil -convert xml1 -o out/PrivacyInfo.xml "$PM"
  T=$(pb NSPrivacyTracking "$PM"); say "NSPrivacyTracking = $T"; [ "$T" = "false" ] || bad "NSPrivacyTracking is not false"
  say "NSPrivacyTrackingDomains = $(pb NSPrivacyTrackingDomains "$PM" | tr -d '\n ')"
  say "NSPrivacyCollectedDataTypes = $(pb NSPrivacyCollectedDataTypes "$PM" | tr -d '\n ')"
  for c in FileTimestamp UserDefaults SystemBootTime DiskSpace; do
    if grep -q "NSPrivacyAccessedAPICategory$c" out/PrivacyInfo.xml; then say "API $c: declared"; else bad "API category $c missing"; fi
  done
  say "--- manifest xml"; cat out/PrivacyInfo.xml | tee -a "$R" >/dev/null
else
  bad "no PrivacyInfo.xcprivacy in the app bundle"
fi

say "== Other privacy manifests inside the .app (libraries / resource bundles)"
N=0
while IFS= read -r f; do
  [ "$f" = "$PM" ] && continue
  N=$((N+1)); plutil -convert xml1 -o /tmp/pm.xml "$f"
  say "$(echo "$f" | sed "s#$APP/##") : $(grep -o 'NSPrivacyAccessedAPICategory[A-Za-z]*' /tmp/pm.xml | sed 's/NSPrivacyAccessedAPICategory//' | sort -u | tr '\n' ' ')"
done < <(find "$APP" -name PrivacyInfo.xcprivacy)
say "$N library manifest(s) found (CocoaPods resource bundles; libraries with none are covered only by the app-level manifest)"

say "== Required-reason API symbols imported by the executable (static libs are linked in)"
EXE="$APP/$(pb CFBundleExecutable "$PL")"
if [ -f "$EXE" ]; then
  nm -u "$EXE" 2>/dev/null | sed 's/^ *//' | sort -u > out/imports.txt
  strings -a "$EXE" | sort -u > out/strings.txt
  chk() { # category regex-for-nm-or-strings
    local cat="$1" re="$2" hits
    hits=$( { grep -E "^($re)\$" out/imports.txt; grep -E "^($re)\$" out/strings.txt; } | sort -u | tr '\n' ' ')
    if [ -n "$hits" ]; then
      say "USES $cat : $hits"
      if ! grep -q "NSPrivacyAccessedAPICategory$cat" out/PrivacyInfo.xml 2>/dev/null; then bad "$cat used by the binary but NOT declared in the app manifest"; fi
    else say "no $cat symbols"; fi
  }
  chk FileTimestamp '_stat|_fstat|_lstat|_fstatat|_getattrlist|_fgetattrlist|_getattrlistbulk|_NSFileCreationDate|_NSFileModificationDate|_NSURLContentModificationDateKey|_NSURLCreationDateKey|_NSURLContentAccessDateKey|_NSURLAttributeModificationDateKey|creationDate|modificationDate'
  chk SystemBootTime '_mach_absolute_time|systemUptime'
  chk DiskSpace '_statfs|_fstatfs|_statvfs|_fstatvfs|_NSURLVolumeAvailableCapacityKey|_NSURLVolumeAvailableCapacityForImportantUsageKey|_NSURLVolumeAvailableCapacityForOpportunisticUsageKey|_NSURLVolumeTotalCapacityKey|_NSFileSystemFreeSize|_NSFileSystemSize|volumeAvailableCapacityForImportantUsage|availableCapacity'
  chk UserDefaults '_OBJC_CLASS_\$_NSUserDefaults|NSUserDefaults'
  chk ActiveKeyboards 'activeInputModes'
  say "== Protected-resource APIs referenced by the binary (App Store Connect ITMS-90683 looks for a purpose string)"
  for pair in 'microphone:NSMicrophoneUsageDescription:_AVMediaTypeAudio|_AVAudioSession|requestRecordPermission|AVAudioApplication' 'photo-library-read:NSPhotoLibraryUsageDescription:PHPhotoLibrary|requestAuthorizationForAccessLevel' 'location:NSLocationWhenInUseUsageDescription:_OBJC_CLASS_\$_CLLocationManager' 'contacts:NSContactsUsageDescription:_OBJC_CLASS_\$_CNContactStore' 'motion:NSMotionUsageDescription:_OBJC_CLASS_\$_CMMotionManager' 'tracking:NSUserTrackingUsageDescription:_OBJC_CLASS_\$_ATTrackingManager|_OBJC_CLASS_\$_ASIdentifierManager'; do
    name=${pair%%:*}; rest=${pair#*:}; key=${rest%%:*}; re=${rest#*:}
    hits=$( { grep -E "^($re)\$" out/imports.txt; grep -E "($re)" out/strings.txt | head -3; } | sort -u | tr '\n' ' ')
    if [ -n "$hits" ]; then
      if pb "$key" "$PL" >/dev/null; then say "binary references $name API ($hits) — covered by $key"; else warn "binary references $name API: $hits (no $key)"; fi
    else say "no $name API reference"; fi
  done
else
  bad "executable not found at $EXE"
fi

say "== App icon"
if [ -n "$IOSDIR" ] && ls "$IOSDIR"/*/Images.xcassets/AppIcon.appiconset/*.png >/dev/null 2>&1; then
  for f in "$IOSDIR"/*/Images.xcassets/AppIcon.appiconset/*.png; do
    say "$(basename "$f"): $(sips -g pixelWidth -g pixelHeight -g hasAlpha "$f" | tail -3 | tr -s ' \n' ' ')"
    sips -g hasAlpha "$f" | grep -q 'hasAlpha: yes' && bad "$(basename "$f") has an alpha channel (App Store rejects it)"
  done
else
  say "no ios/ project dir (app came from the build cache) — icon alpha not checked this run"
fi
if [ -f "$APP/Assets.car" ]; then xcrun assetutil --info "$APP/Assets.car" 2>/dev/null | grep -E '"Name" : "AppIcon|"PixelWidth" : 1024' | sort | uniq -c | head -5 | tee -a "$R"; fi

{ echo '### Store config (built .app)'; echo '```'; grep -v '^<\|^--- manifest' "$R"; echo '```'; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit $FAIL
