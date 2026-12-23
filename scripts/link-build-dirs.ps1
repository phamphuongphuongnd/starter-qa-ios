<#
  Puts every native build folder on C: (D: is nearly full) as junctions into C:\gradle-out\<app folder name> (e.g.
  C:\gradle-out\A011-habitlog for D:\Mobile App\apps\A011-habitlog; -Out to choose another). Run after
  `npm ci` / `npm install` and after `npx expo prebuild --clean` (both remove the junctions), before Gradle:
      powershell -ExecutionPolicy Bypass -File .\scripts\link-build-dirs.ps1
  Also writes android\local.properties (prebuild removes it). A real folder already there is left alone and reported.
  Never `git worktree remove` / `rm -r` through a junction: remove it first with [IO.Directory]::Delete(path, $false).
#>
param([string]$Out = (Join-Path 'C:\gradle-out' (Split-Path -Leaf (Split-Path -Parent $PSScriptRoot))))
$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot
$dirs = @()
foreach ($base in 'node_modules', 'modules') {
  $root = Join-Path $app $base
  foreach ($p in Get-ChildItem $root -Directory) {
    $pkgs = if ($p.Name.StartsWith('@')) { Get-ChildItem $p.FullName -Directory } else { @($p) }
    foreach ($k in $pkgs) {
      if (-not (Test-Path (Join-Path $k.FullName 'android\build.gradle')) -and -not (Test-Path (Join-Path $k.FullName 'android\build.gradle.kts'))) { continue }
      $dirs += (Join-Path $k.FullName 'android\build')
      if (Test-Path (Join-Path $k.FullName 'android\CMakeLists.txt')) { $dirs += (Join-Path $k.FullName 'android\.cxx') }
    }
  }
}
if (Test-Path (Join-Path $app 'android\app')) {
  $dirs += 'build', 'app\build', 'app\.cxx' | ForEach-Object { Join-Path $app "android\$_" }
  $lp = Join-Path $app 'android\local.properties'
  if (-not (Test-Path $lp)) { [IO.File]::WriteAllText($lp, "sdk.dir=$($env:LOCALAPPDATA -replace '\\', '/')/Android/Sdk`n") }
}
$made = 0; $kept = 0
foreach ($d in $dirs) {
  if (Test-Path $d) {
    if (-not ((Get-Item -Force $d).Attributes -band [IO.FileAttributes]::ReparsePoint)) { Write-Warning "real folder, not linked: $d" }
    else { $kept++ }
    continue
  }
  $target = Join-Path $Out ($d.Substring($app.Length + 1) -replace '[\\/]', '__')
  New-Item -ItemType Directory -Force $target | Out-Null
  New-Item -ItemType Junction -Path $d -Target $target | Out-Null
  $made++
}
Write-Output "junctions: $made new, $kept already there -> $Out"
