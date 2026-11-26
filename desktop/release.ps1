# Build the two release artefacts and publish them.
#
#   .\desktop\release.ps1                     build the zip, print what to do next
#   .\desktop\release.ps1 -Publish            ... and create/update the release
#   .\desktop\release.ps1 -Exe path\to\MGDMT.exe -Publish
#
# Run it from the repo root, in PowerShell, after `cargo build --release` has
# succeeded. It compiles nothing: it stages the folder, refuses an exe older than
# the Rust sources, zips the loose copy, and hands both to `gh`.
#
# Two assets, two recipients:
#   MGDMT.exe                  for someone who clones the repo — drop it next to
#                              index.html, and `git pull` updates the app forever
#   MGDMT-<version>-win64.zip     the whole folder, for someone who will not clone
#
# Paths use forward slashes: PowerShell on Windows accepts them, and it keeps this
# script runnable (and tested) off Windows too.

[CmdletBinding()]
param(
  [string]$Exe = "src-tauri/target/release/mgdmt.exe",
  [string]$Version = "0.1.0",
  [string]$Tag = "desktop-0.1.0",
  [string]$Repo = "mustroomf/MGDMT",
  [switch]$Publish,
  [switch]$Draft
)

$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$dist = Join-Path $root "desktop/dist"
$zip = Join-Path $root "MGDMT-$Version-win64.zip"
$notes = Join-Path $root "desktop/RELEASE-NOTES.md"

if (-not (Test-Path (Join-Path $root "index.html"))) {
  throw "run this from the repo root (no index.html here): $root"
}
if (-not (Test-Path $notes)) { throw "missing $notes" }

# 1. The folder that ships. Always re-staged: a stale dist is how "the update did
#    nothing" starts.
Write-Host "staging..." -ForegroundColor Cyan
node desktop/stage.mjs
if ($LASTEXITCODE -ne 0) { throw "staging failed" }

# 2. The exe. Refuse a missing one, and refuse one older than anything that gets
#    compiled into it — that is the "I forgot to rebuild" case, and it ships
#    silently otherwise.
if (-not (Test-Path $Exe)) {
  throw "no exe at $Exe — run: cd src-tauri; cargo build --release"
}
$exeInfo = Get-Item $Exe
#    Not just the .rs files. The icon is *compiled into* the binary by
#    tauri_build, and tauri.conf.json decides the window title and size — so an
#    icon-only change leaves an exe that silently ships the previous mark. This
#    guard watched only src-tauri/src and would have passed that ship.
$inputs = @(
  (Join-Path $root "src-tauri/src"),
  (Join-Path $root "src-tauri/icons"),
  (Join-Path $root "src-tauri/Cargo.toml"),
  (Join-Path $root "src-tauri/build.rs"),
  (Join-Path $root "src-tauri/tauri.conf.json")
)
$newestSource = Get-ChildItem $inputs -Recurse -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($newestSource -and $newestSource.LastWriteTime -gt $exeInfo.LastWriteTime) {
  throw "the exe is older than $($newestSource.Name) — rebuild: cd src-tauri; cargo build --release"
}
$bare = Join-Path $dist "MGDMT.exe"
Copy-Item $exeInfo.FullName $bare -Force
Write-Host ("exe: {0:N1} MB -> desktop/dist/MGDMT.exe" -f ($exeInfo.Length / 1MB)) -ForegroundColor Cyan

# ... and to the repo root, which is the *committed* copy: a clone has to be
# runnable in one step, so `MGDMT.exe` sits next to index.html. Writing it here is
# what stops the root copy drifting into a stale binary that looks like a build —
# there are three copies of this exe on disk and only this script should ever
# produce the other two.
$rootExe = Join-Path $root "MGDMT.exe"
Copy-Item $exeInfo.FullName $rootExe -Force
Write-Host ("exe: {0:N1} MB -> MGDMT.exe (repo root, commit this one)" -f ($exeInfo.Length / 1MB)) -ForegroundColor Cyan

# 3. The loose copy: the app folder with the exe inside it.
Write-Host "zipping..." -ForegroundColor Cyan
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $dist "*") -DestinationPath $zip
Write-Host ("zip: {0}  ({1:N1} MB)" -f (Split-Path $zip -Leaf), ((Get-Item $zip).Length / 1MB)) -ForegroundColor Cyan

if (-not $Publish) {
  Write-Host ""
  Write-Host "built, nothing published. when ready:" -ForegroundColor Yellow
  Write-Host "  .\desktop\release.ps1 -Publish"
  Write-Host ""
  Write-Host "or by hand:"
  Write-Host "  gh release create $Tag `"$bare`" `"$zip`" --repo $Repo --title `"Goobable $Version`" --notes-file desktop/RELEASE-NOTES.md"
  return
}

# 4. Publish. Idempotent: an existing release is edited and its assets replaced,
#    so rebuilding the exe later needs no new tag and no new version number.
Write-Host "publishing $Tag to $Repo..." -ForegroundColor Cyan
gh release view $Tag --repo $Repo *> $null
$exists = ($LASTEXITCODE -eq 0)

if (-not $exists) {
  $ghArgs = @("release", "create", $Tag, $bare, $zip,
    "--repo", $Repo, "--title", "Goobable $Version", "--notes-file", $notes)
  if ($Draft) { $ghArgs += "--draft" }
  gh @ghArgs
  if ($LASTEXITCODE -ne 0) { throw "gh release create failed" }
} else {
  gh release edit $Tag --repo $Repo --title "Goobable $Version" --notes-file $notes
  if ($LASTEXITCODE -ne 0) { throw "gh release edit failed" }
  # --clobber: this release is meant to be replaced in place.
  gh release upload $Tag $bare $zip --repo $Repo --clobber
  if ($LASTEXITCODE -ne 0) { throw "gh release upload failed" }
}

Write-Host ""
Write-Host "done: https://github.com/$Repo/releases/tag/$Tag" -ForegroundColor Green
Write-Host "the bare exe is for a cloner; the zip is for someone who will not clone."
