# Sarha phone app: Android SDK ke tools se seedha APK (Gradle ki zaroorat nahi).
# Chalao: powershell -ExecutionPolicy Bypass -File phone\build.ps1
$ErrorActionPreference = "Continue" # native tools stderr par likhte hain; galti $LASTEXITCODE se pakadte hain
$here = $PSScriptRoot
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "C:\Android" }
$bt = Get-ChildItem "$sdk\build-tools" -Directory | Sort-Object { [version]($_.Name -replace '[^\d.]', '') } | Select-Object -Last 1 -ExpandProperty FullName
$jar = Get-ChildItem "$sdk\platforms" -Directory | Where-Object { Test-Path "$($_.FullName)\android.jar" } | Sort-Object Name | Select-Object -Last 1 | ForEach-Object { "$($_.FullName)\android.jar" }
$out = Join-Path $here "build"
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$out\classes", "$out\dex", "$out\gen" | Out-Null

# Icon: Sarha ka nishaan (electron/sarha.ico) se PNG
Add-Type -AssemblyName System.Drawing
# .ico ke andar sabse badi tasveer (PNG ya BMP) nikaalo
$bytes = [IO.File]::ReadAllBytes((Join-Path $here "..\electron\sarha.ico"))
$count = [BitConverter]::ToUInt16($bytes, 4)
$best = $null
for ($i = 0; $i -lt $count; $i++) {
  $o = 6 + 16 * $i
  $w = if ($bytes[$o] -eq 0) { 256 } else { $bytes[$o] }
  $size = [BitConverter]::ToUInt32($bytes, $o + 8)
  $at = [BitConverter]::ToUInt32($bytes, $o + 12)
  if (-not $best -or $w -gt $best.w) { $best = @{ w = $w; size = $size; at = $at } }
}
$frame = New-Object byte[] $best.size
[Array]::Copy($bytes, $best.at, $frame, 0, $best.size)
$isPng = $frame[0] -eq 0x89 -and $frame[1] -eq 0x50
$src = if ($isPng) { [System.Drawing.Bitmap]::FromStream((New-Object IO.MemoryStream(, $frame))) } else { (New-Object System.Drawing.Icon((Join-Path $here "..\electron\sarha.ico"), 128, 128)).ToBitmap() }
foreach ($d in @(@{ n = "mdpi"; s = 48 }, @{ n = "hdpi"; s = 72 }, @{ n = "xhdpi"; s = 96 }, @{ n = "xxhdpi"; s = 144 }, @{ n = "xxxhdpi"; s = 192 })) {
  $dir = Join-Path $here "res\mipmap-$($d.n)"
  New-Item -ItemType Directory -Force $dir | Out-Null
  $bmp = New-Object System.Drawing.Bitmap($d.s, $d.s)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($src, 0, 0, $d.s, $d.s)
  $g.Dispose()
  $bmp.Save((Join-Path $dir "ic_launcher.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

& "$bt\aapt2.exe" compile --dir (Join-Path $here "res") -o "$out\res.zip"
if ($LASTEXITCODE) { throw "aapt2 compile failed" }
& "$bt\aapt2.exe" link -I $jar --manifest (Join-Path $here "AndroidManifest.xml") -o "$out\base.apk" --java "$out\gen" "$out\res.zip" --min-sdk-version 26 --target-sdk-version 35
if ($LASTEXITCODE) { throw "aapt2 link failed" }

$java = Get-ChildItem (Join-Path $here "src"), "$out\gen" -Recurse -Filter *.java | ForEach-Object FullName
& javac -encoding UTF-8 -Xlint:-deprecation -nowarn --release 11 -classpath $jar -d "$out\classes" @java 2>&1 | Where-Object { "$_" -notmatch "^Note:" }
if ($LASTEXITCODE) {
  & javac -encoding UTF-8 -source 11 -target 11 -bootclasspath $jar -classpath $jar -d "$out\classes" @java
  if ($LASTEXITCODE) { throw "javac failed" }
}
$classes = Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object FullName
& "$bt\d8.bat" --release --min-api 26 --lib $jar --output "$out\dex" @classes
if ($LASTEXITCODE) { throw "d8 failed" }

Copy-Item "$out\base.apk" "$out\unsigned.apk"
Push-Location "$out\dex"
& jar -uf "$out\unsigned.apk" classes.dex
Pop-Location
& "$bt\zipalign.exe" -f -p 4 "$out\unsigned.apk" "$out\aligned.apk"
if ($LASTEXITCODE) { throw "zipalign failed" }

# Apni sign karne wali chaabi (sirf is PC par; app update ke liye wahi chahiye)
$ks = Join-Path $here "sarha-phone.keystore"
$pass = "sarha-phone-local"
if (-not (Test-Path $ks)) {
  & keytool -genkeypair -keystore $ks -storepass $pass -keypass $pass -alias sarha -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Sarha Phone" 2>&1 | Out-Null
}
& "$bt\apksigner.bat" sign --ks $ks --ks-pass "pass:$pass" --key-pass "pass:$pass" --out (Join-Path $here "Sarha.apk") "$out\aligned.apk"
if ($LASTEXITCODE) { throw "apksigner failed" }
& "$bt\apksigner.bat" verify (Join-Path $here "Sarha.apk")
if ($LASTEXITCODE) { throw "apk verify failed" }

# GitHub release ke liye dono file saath chadhao: app Sara-Phone.txt se naya version pehchanti hai (Updater.java)
Copy-Item (Join-Path $here "Sarha.apk") "$out\Sara-Phone.apk"
$m = ([xml](Get-Content (Join-Path $here "AndroidManifest.xml") -Raw)).manifest
$ns = "http://schemas.android.com/apk/res/android"
$apk = Get-Item "$out\Sara-Phone.apk"
$sha = (Get-FileHash $apk.FullName -Algorithm SHA256).Hash.ToLower()
$lines = "code=$($m.GetAttribute('versionCode', $ns))", "name=$($m.GetAttribute('versionName', $ns))", "size=$($apk.Length)", "sha256=$sha"
[IO.File]::WriteAllText("$out\Sara-Phone.txt", ($lines -join "`n") + "`n")
"Built: $(Join-Path $here 'Sarha.apk')"
"For the release: $out\Sara-Phone.apk and $out\Sara-Phone.txt"

