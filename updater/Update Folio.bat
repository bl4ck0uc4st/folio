@echo off
setlocal
rem Update Folio (Windows)
rem
rem Double-click this file to update the Folio.html in this folder. It asks GitHub for the newest
rem version number, downloads the new Folio.html, checks its SHA-256 fingerprint against the
rem published one, keeps your old copy in "Older versions" and opens the new one. If the scan
rem helper (folio-scan-helper.py) is in this folder too, it is updated the same way. Nothing else
rem is touched, and nothing about you or your files is sent anywhere.
rem
rem The work is done by the PowerShell part at the end of this file. For testing:
rem   set FOLIO_UPDATE_BASE=http://127.0.0.1:8000/   fetch from another server instead of GitHub
rem   set FOLIO_UPDATE_NO_OPEN=1                     do not open Folio afterwards
rem   set FOLIO_UPDATE_NO_PAUSE=1                    do not wait for a key at the end
title Update Folio
set "FOLIO_SELF=%~f0"
set "FOLIO_DIR=%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NoLogo -Command "$t = [IO.File]::ReadAllText($env:FOLIO_SELF); $i = $t.IndexOf('##POWER' + 'SHELL##'); Invoke-Expression $t.Substring($i)"
set "FOLIO_CODE=%ERRORLEVEL%"
echo.
if not defined FOLIO_UPDATE_NO_PAUSE pause
exit /b %FOLIO_CODE%
##POWERSHELL##
# Everything below is PowerShell, run by the line above that starts with "%SystemRoot%".
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

$base = 'https://raw.githubusercontent.com/bl4ck0uc4st/folio/'
if ($env:FOLIO_UPDATE_BASE) { $base = $env:FOLIO_UPDATE_BASE }
if (-not $base.EndsWith('/')) { $base = $base + '/' }
$dir = $env:FOLIO_DIR
$folio = [IO.Path]::Combine($dir, 'Folio.html')
$helper = [IO.Path]::Combine($dir, 'folio-scan-helper.py')

function Read-Head([string]$path) {
  $fs = [IO.File]::OpenRead($path)
  try {
    $buf = New-Object byte[] 16384
    $n = $fs.Read($buf, 0, $buf.Length)
    return [Text.Encoding]::UTF8.GetString($buf, 0, $n)
  } finally { $fs.Dispose() }
}
# The version written inside a Folio file (empty if there is none).
function Get-PageVersion([string]$path) {
  $m = [regex]::Match((Read-Head $path), '<meta name="folio-version" content="([0-9][0-9.]*)"')
  if ($m.Success) { return $m.Groups[1].Value }
  return ''
}
# Downloads must come from Folio's own folder on GitHub (or the test server).
function Test-Ours([string]$url) {
  return $url.StartsWith($base, [StringComparison]::Ordinal) -and -not $url.Contains('..') -and -not ($url -match '%2e')
}
function Get-Sha256([string]$path) {
  return (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
}
function New-TempName {
  return [IO.Path]::Combine([IO.Path]::GetTempPath(), 'Folio-update-' + [guid]::NewGuid().ToString('N'))
}
function Remove-Quietly([string]$path) {
  if ($path -and [IO.File]::Exists($path)) { try { [IO.File]::Delete($path) } catch { } }
}

Write-Host 'Update Folio'
Write-Host '============'
Write-Host ''

if (-not [IO.File]::Exists($folio)) {
  Write-Host "There's no Folio.html in this folder:"
  Write-Host "  $dir"
  Write-Host ''
  Write-Host 'Keep this updater in the same folder as Folio.html, then open it again.'
  exit 1
}
$current = Get-PageVersion $folio
if (-not $current) {
  if ((Read-Head $folio) -match '<title>(Folio|PDF Toolkit)</title>') {
    $current = '1.0.0'
  } else {
    Write-Host "The Folio.html in this folder doesn't look like Folio, so it was left alone."
    exit 1
  }
}
if (-not ($current -match '^\d+\.\d+\.\d+$')) { $current = '0.0.0' }
Write-Host "Your Folio: version $current"
Write-Host 'Checking GitHub for a newer version...'

$text = $null
try {
  $resp = Invoke-WebRequest -Uri ($base + 'main/version.json') -UseBasicParsing -TimeoutSec 60
  $text = $resp.Content
  if ($text -is [byte[]]) { $text = [Text.Encoding]::UTF8.GetString($text) }
} catch {
  $err = $_
  $code = 0
  try { $code = [int]$err.Exception.Response.StatusCode } catch { }
  Write-Host ''
  if ($code -ge 400) {
    Write-Host "GitHub doesn't have the update information right now. Please try again later."
  } else {
    Write-Host "Couldn't reach GitHub. Check that you're connected to the internet, then try again."
    Write-Host '(Folio itself works offline. Only updating needs the internet.)'
  }
  exit 1
}

$info = $null
try { $info = $text | ConvertFrom-Json } catch { $info = $null }
$latest = ''
$htmlUrl = ''
$htmlSha = ''
if ($info) {
  $latest = [string]$info.version
  $htmlUrl = [string]$info.html_url
  $htmlSha = ([string]$info.html_sha256).ToLowerInvariant()
}
if (-not ($latest -match '^\d+\.\d+\.\d+$') -or -not ($htmlSha -match '^[0-9a-f]{64}$') -or -not (Test-Ours $htmlUrl)) {
  Write-Host ''
  Write-Host "The update information from GitHub didn't look right, so nothing was changed."
  Write-Host 'Please try again later.'
  exit 1
}

if ([version]$latest -le [version]$current) {
  Write-Host ''
  Write-Host "Folio is up to date. Version $current is the newest."
  exit 0
}

Write-Host "Folio $latest is available. Downloading it..."
$tmp = New-TempName
try {
  Invoke-WebRequest -Uri $htmlUrl -OutFile $tmp -UseBasicParsing -TimeoutSec 900
} catch {
  Remove-Quietly $tmp
  Write-Host ''
  Write-Host "The download didn't finish. Check your internet connection and try again."
  Write-Host 'Nothing was changed.'
  exit 1
}
if ((Get-Sha256 $tmp) -ne $htmlSha -or (Get-PageVersion $tmp) -ne $latest) {
  Remove-Quietly $tmp
  Write-Host ''
  Write-Host "The download didn't pass the safety check: it doesn't match the published"
  Write-Host "fingerprint of Folio $latest, so it wasn't used. Nothing was changed."
  Write-Host 'Please try again later.'
  exit 1
}

# The scan helper, if it's here: same checks; a problem with it doesn't stop the update.
$helperTmp = $null
$helperUrl = [string]$info.helper_url
$helperSha = ([string]$info.helper_sha256).ToLowerInvariant()
if ([IO.File]::Exists($helper) -and ($helperSha -match '^[0-9a-f]{64}$') -and (Test-Ours $helperUrl)) {
  $t = New-TempName
  try {
    Invoke-WebRequest -Uri $helperUrl -OutFile $t -UseBasicParsing -TimeoutSec 300
    if ((Get-Sha256 $t) -eq $helperSha) { $helperTmp = $t } else { Remove-Quietly $t }
  } catch { Remove-Quietly $t }
}

try {
  $older = [IO.Path]::Combine($dir, 'Older versions')
  [void][IO.Directory]::CreateDirectory($older)
  [IO.File]::Copy($folio, [IO.Path]::Combine($older, "Folio $current.html"), $true)
} catch {
  Remove-Quietly $tmp
  Remove-Quietly $helperTmp
  Write-Host ''
  Write-Host "Couldn't keep a backup of your current Folio, so nothing was changed."
  exit 1
}
try {
  [IO.File]::Copy($tmp, $folio, $true)
} catch {
  Remove-Quietly $tmp
  Remove-Quietly $helperTmp
  Write-Host ''
  Write-Host "Couldn't replace Folio.html. Close any program that's using it and try again."
  Write-Host 'Your old copy is safe in the "Older versions" folder.'
  exit 1
}
Remove-Quietly $tmp
if ($helperTmp) {
  try { [IO.File]::Copy($helperTmp, $helper, $true) } catch { }
  Remove-Quietly $helperTmp
}

Write-Host ''
Write-Host "Done! Folio is now version $latest."
Write-Host 'Your old copy is in the "Older versions" folder, in case you need it.'
if (-not $env:FOLIO_UPDATE_NO_OPEN) {
  Write-Host 'Opening the new Folio...'
  Invoke-Item -LiteralPath $folio
}
exit 0
