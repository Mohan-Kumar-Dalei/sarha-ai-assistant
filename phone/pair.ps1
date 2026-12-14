# Phone ko USB se Sarha ke saath jodo (link + chaabi app ke apne folder mein; chaabi screen par nahi dikhti).
# Chalao: powershell -ExecutionPolicy Bypass -File phone\pair.ps1
$ErrorActionPreference = "Continue"
$root = Split-Path $PSScriptRoot -Parent
$adb = if ($env:ANDROID_HOME) { "$env:ANDROID_HOME\platform-tools\adb.exe" } else { "C:\Android\platform-tools\adb.exe" }
$data = Join-Path $root ".data"

$phone = Get-Content (Join-Path $data "phone.json") -Raw | ConvertFrom-Json
$url = if ($phone.domain) { "https://$($phone.domain)" } else {
  (Select-String -Path (Join-Path $data "logs\phone.log") -Pattern "https://\S*ngrok-free\.(app|dev)" -AllMatches | Select-Object -Last 1).Matches[-1].Value
}
if (-not $url -or -not $phone.key) { "Turn on Phone access in Sarha's Settings first."; exit 1 }

$tmp = Join-Path $env:TEMP "sarha-pair.json"
@{ url = $url; key = $phone.key } | ConvertTo-Json -Compress | Set-Content $tmp -Encoding ASCII
& $adb shell mkdir -p /sdcard/Android/data/com.sarha.phone/files | Out-Null
& $adb push $tmp /sdcard/Android/data/com.sarha.phone/files/pair.json | Out-Null
$ok = $LASTEXITCODE -eq 0
Remove-Item $tmp -Force
if (-not $ok) { "Phone not found. Connect it with USB and allow USB debugging."; exit 1 }
& $adb shell am force-stop com.sarha.phone | Out-Null
& $adb shell am start -n com.sarha.phone/.MainActivity | Out-Null
"Paired with $url"
