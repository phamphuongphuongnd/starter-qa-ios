<#
  Build the signed Google Play bundle (.aab) for Starter. Run it yourself in PowerShell from the app folder:

      cd "D:\Mobile App\apps\<app-code>"
      powershell -ExecutionPolicy Bypass -File .\scripts\build-aab.ps1

  Check only (no password, no build; safe to run any time):

      powershell -ExecutionPolicy Bypass -File .\scripts\build-aab.ps1 -Check

  It asks for the upload-key password (hidden), checks the key opens, builds the release bundle, checks the bundle
  really is signed with YOUR key (not the debug key), has no dev / QA code (scripts\check-release-bundle.mjs clean on
  the bundle's own JS), and copies it to .\dist\. The password is
  only held in this process's memory and environment; it is never written to a file or to the repo.
  The key file is never created by this script: it must already exist (see docs\release\BUILD-AAB.md).
#>
param(
  [string]$Keystore = 'D:\Keys\starter-upload.jks',
  [string]$Alias = 'starter',
  [switch]$Check
)
$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot

function Read-Secret([string]$Prompt) {
  $s = Read-Host $Prompt -AsSecureString
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Fail([string]$Message) { throw $Message }

# ---- 1) ready? (nothing secret is read here: the key file is only looked for, never opened)
if (-not (Test-Path $Keystore)) { Fail "Upload key not found: $Keystore (create it first: docs\release\BUILD-AAB.md)" }
$candidates = @('C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe')
if ($env:JAVA_HOME) { $candidates += (Join-Path $env:JAVA_HOME 'bin\keytool.exe') }
$keytool = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $keytool) { Fail 'keytool.exe not found (install Android Studio or set JAVA_HOME).' }
if ($env:ENTRY_FILE) { Fail "ENTRY_FILE is set ($env:ENTRY_FILE): that would put test code in the release. Run: Remove-Item Env:ENTRY_FILE" }
$gradlew = Join-Path $app 'android\gradlew.bat'
$gradleFile = Join-Path $app 'android\app\build.gradle'
if (-not (Test-Path $gradlew) -or -not (Test-Path $gradleFile)) { Fail 'android\ is missing: run  npx expo prebuild -p android --clean --no-install  then  scripts\link-build-dirs.ps1' }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Fail 'python not found (needed for scripts\check-aab.py).' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'node not found.' }

$gradle = Get-Content $gradleFile -Raw
$code = [regex]::Match($gradle, 'versionCode\s+(\d+)').Groups[1].Value
$name = [regex]::Match($gradle, 'versionName\s+"([^"]+)"').Groups[1].Value
$appJson = Get-Content (Join-Path $app 'app.json') -Raw | ConvertFrom-Json
if ($appJson.expo.version -ne $name -or [string]$appJson.expo.android.versionCode -ne $code) {
  Fail "android\app\build.gradle says $name ($code) but app.json says $($appJson.expo.version) ($($appJson.expo.android.versionCode)): run  npx expo prebuild -p android --clean --no-install  and  scripts\link-build-dirs.ps1"
}
$props = Get-Content (Join-Path $app 'android\gradle.properties') -Raw
if ($props -notmatch '(?m)^android\.enableMinifyInReleaseBuilds=true') { Fail 'R8 is off (android.enableMinifyInReleaseBuilds=true is missing in android\gradle.properties).' }
$buildDir = Join-Path $app 'android\app\build'
if ((Test-Path $buildDir) -and -not ((Get-Item -Force $buildDir).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  Write-Warning 'android\app\build is a real folder, not a link to C: (D: may run out of space). Run scripts\link-build-dirs.ps1 first.'
}
$head = (& git -C $app rev-parse --short HEAD 2>$null)
$dirty = (& git -C $app status --porcelain 2>$null | Where-Object { $_ -notmatch '^\?\? ' })
if ($dirty) { Write-Warning "There are uncommitted changes (git status): the bundle would not match commit $head." }
Write-Host ''
Write-Host "Ready: Starter $name (versionCode $code), commit $head" -ForegroundColor Green
Write-Host "  upload key : $Keystore (alias $Alias, password asked below)"
Write-Host "  output     : $(Join-Path $app "dist\starter-$name-$code.aab")"
if ($Check) { Write-Host 'Check only: nothing was built.'; return }

# ---- 2) the password must open the keystore and the alias must exist, then build
$store = Read-Secret 'Keystore password'
$key = Read-Secret 'Key password (just press Enter if it is the same)'
if (-not $key) { $key = $store }

try {
  $env:STARTER_CHECK = $store
  & $keytool -list -keystore $Keystore -alias $Alias -storepass:env STARTER_CHECK | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail 'Wrong keystore password, or the alias does not exist.' }
  Remove-Item Env:\STARTER_CHECK -ErrorAction SilentlyContinue

  # the init script reads these variables; they live only in this process
  $env:STARTER_KEYSTORE = $Keystore
  $env:STARTER_KEY_ALIAS = $Alias
  $env:STARTER_STORE_PASS = $store
  $env:STARTER_KEY_PASS = $key
  $env:METRO_CACHE_ROOT = Join-Path $app '.metro-cache'
  # A store bundle never has the QA flag. Gradle does not see an environment variable as an input: after a QA build the
  # JS bundle task says UP-TO-DATE and the old QA bundle (with dev code) would go into the .aab — so it always reruns.
  Remove-Item Env:\EXPO_PUBLIC_DEV_BENCH -ErrorAction SilentlyContinue
  Push-Location (Join-Path $app 'android')
  try {
    & .\gradlew.bat :app:createBundleReleaseJsAndAssets --rerun bundleRelease -I (Join-Path $PSScriptRoot 'signing.init.gradle') --max-workers=2 `
      '-Dorg.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=2048m' '-Pkotlin.compiler.execution.strategy=in-process' '-Pkotlin.incremental=false' --console=plain
  } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { Fail 'Gradle build failed (see the messages above).' }
} finally {
  foreach ($n in 'STARTER_KEYSTORE', 'STARTER_KEY_ALIAS', 'STARTER_STORE_PASS', 'STARTER_KEY_PASS', 'STARTER_CHECK') {
    Remove-Item "Env:\$n" -ErrorAction SilentlyContinue
  }
}

# ---- 3) the bundle must carry your certificate, not the debug one, and no test code
$aab = Join-Path $app 'android\app\build\outputs\bundle\release\app-release.aab'
if (-not (Test-Path $aab)) { Fail "Bundle not found: $aab" }
$cert = & $keytool -printcert -jarfile $aab
if (($cert -join "`n") -match 'Android Debug') { Fail 'The bundle is signed with the DEBUG key. Do not upload it.' }
# the bundle's own JS (Hermes file) out of the .aab, then the same markers as npm run check:release:bundle
Add-Type -AssemblyName System.IO.Compression.FileSystem
$js = Join-Path ([IO.Path]::GetTempPath()) "release-bundle-$PID.hbc"
$zip = [IO.Compression.ZipFile]::OpenRead($aab)
try {
  $entry = $zip.GetEntry('base/assets/index.android.bundle')
  if (-not $entry) { Fail 'No base/assets/index.android.bundle in the .aab.' }
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $js, $true)
} finally { $zip.Dispose() }
try {
  $test = (& node (Join-Path $app 'scripts\check-release-bundle.mjs') clean --file $js 2>&1) -join ' '
  $clean = $LASTEXITCODE -eq 0
} finally { Remove-Item $js -ErrorAction SilentlyContinue }
if (-not $clean) { Fail "Dev / QA code is inside the bundle: $test. Do not upload it." }

# ---- 4) copy to dist\ with the version in the name, then the full report
$dist = Join-Path $app 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$out = Join-Path $dist "starter-$name-$code.aab"
Copy-Item $aab $out -Force
Write-Host ''
Write-Host "OK: $out" -ForegroundColor Green
Write-Host ('Size: {0:N1} MB   Commit: {1}   {2}' -f ((Get-Item $out).Length / 1MB), $head, $test)
$cert | Select-String 'Owner:|SHA1:|SHA256:|Valid from:'
Write-Host ''
& python -I (Join-Path $PSScriptRoot 'check-aab.py') $out
Write-Host ''
Write-Host 'The signed .aab is ready. Tell Claude: it checks the report above (package, versions, permissions, ABIs, certificate).'
