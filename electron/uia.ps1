# Sara ki aankh, Windows ke andar se: saamne wali khidki aur taskbar mein kya-kya dabaya ya likha ja sakta hai, aur kahan.
# Chalu rehta hai. stdin par har line "look" (ya "look <hwnd,hwnd jo chhodne hain>"); jawab ek line JSON: [{kind, name, x, y, w, h}] asli pixel mein.
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class SarhaWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
}
"@
[void][SarhaWin]::SetProcessDpiAwarenessContext([IntPtr](-4))

$A = [System.Windows.Automation.AutomationElement]
$T = [System.Windows.Automation.ControlType]
$KINDS = @{
  $T::Button = "button"; $T::SplitButton = "button"; $T::Hyperlink = "link"; $T::Edit = "text field"; $T::Document = "text area"; $T::ComboBox = "dropdown"
  $T::CheckBox = "checkbox"; $T::RadioButton = "option"; $T::MenuItem = "menu item"; $T::TabItem = "tab"; $T::ListItem = "list item"; $T::TreeItem = "tree item"
  $T::DataItem = "row"; $T::MenuBar = "menu"; $T::Slider = "slider"
}
$want = New-Object System.Collections.Generic.List[System.Windows.Automation.Condition]
foreach ($k in $KINDS.Keys) { $want.Add((New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $k))) }
$cond = New-Object System.Windows.Automation.AndCondition(
  (New-Object System.Windows.Automation.PropertyCondition($A::IsOffscreenProperty, $false)),
  (New-Object System.Windows.Automation.OrCondition($want.ToArray()))
)
$cache = New-Object System.Windows.Automation.CacheRequest
foreach ($p in @($A::NameProperty, $A::ControlTypeProperty, $A::BoundingRectangleProperty, $A::IsEnabledProperty, $A::IsPasswordProperty)) { $cache.Add($p) }
$cache.AutomationElementMode = [System.Windows.Automation.AutomationElementMode]::None

function Front($skip) {
  # Saamne wali khidki; agar wo Sara ki apni ho to uske neeche wali.
  $h = [SarhaWin]::GetForegroundWindow()
  for ($i = 0; $i -lt 40 -and $h -ne [IntPtr]::Zero; $i++) {
    $cloaked = 0
    [void][SarhaWin]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4)
    if (-not $skip.Contains([long]$h) -and [SarhaWin]::IsWindowVisible($h) -and -not [SarhaWin]::IsIconic($h) -and $cloaked -eq 0 -and [SarhaWin]::GetWindowTextLength($h) -gt 0) { return $h }
    $h = [SarhaWin]::GetWindow($h, 2)
  }
  return [IntPtr]::Zero
}

function Grab($root, $from, $out, $limit) {
  if (-not $root) { return }
  $push = $cache.Activate()
  try { $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond) } finally { $push.Dispose() }
  # Tab pehle: lambe panne mein baaki cheezon se jagah bhar jaaye to bhi khule hue tab list mein rahein
  $tabs = @($all | Where-Object { $_.Cached.ControlType -eq $T::TabItem } | Select-Object -First 60)
  $rest = @($all | Where-Object { $_.Cached.ControlType -ne $T::TabItem })
  foreach ($e in ($tabs + $rest)) {
    if ($out.Count -ge $limit) { break }
    $c = $e.Cached
    $r = $c.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -lt 4 -or $r.Height -lt 4 -or -not $c.IsEnabled) { continue }
    $name = ($c.Name -replace "\s+", " ").Trim()
    $kind = $KINDS[$c.ControlType]
    if ($c.IsPassword) { $kind = "password field" }
    if (-not $name -and $kind -notin @("text field", "text area", "password field", "dropdown")) { continue }
    if ($name.Length -gt 70) { $name = $name.Substring(0, 70) }
    $out.Add([ordered]@{ kind = $kind; name = $name; x = [int]$r.X; y = [int]$r.Y; w = [int]$r.Width; h = [int]$r.Height; from = $from })
  }
}

function Describe($e) {
  # Seekhte waqt: is cheez ka naam aur kism. Bina naam wali ho to upar wale (jiske andar hai) se.
  $kind = ""; $name = ""; $password = $false
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  for ($i = 0; $i -lt 6 -and $e; $i++) {
    $c = $e.Current
    if ($c.IsPassword) { $password = $true }
    $k = $KINDS[$c.ControlType]
    $n = ($c.Name -replace "\s+", " ").Trim()
    if (-not $kind -and $k) { $kind = $k }
    if (-not $name -and $n -and $n.Length -le 80) { $name = $n }
    if ($kind -and $name) { break }
    $e = $walker.GetParent($e)
  }
  if ($password) { $kind = "password field" }
  return @{ kind = $kind; name = $name; password = $password }
}

function Owner($h) {
  $top = [SarhaWin]::GetAncestor($h, 2)
  $procId = [uint32]0
  [void][SarhaWin]::GetWindowThreadProcessId($top, [ref]$procId)
  $app = ""
  try { $app = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { }
  $title = ""
  try { $title = $A::FromHandle($top).Current.Name } catch { }
  return @{ hwnd = [long]$top; window = $title; app = $app }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line.StartsWith("at ") -or $line -eq "focus") {
    # Seekhna: click kahan hua (at x y), ya abhi kis cheez mein likha ja raha hai (focus)
    $got = @{ kind = ""; name = ""; password = $false; hwnd = 0; window = ""; app = "" }
    try {
      if ($line -eq "focus") {
        $e = $A::FocusedElement
        $h = [SarhaWin]::GetForegroundWindow()
      } else {
        $xy = $line.Substring(3).Split(" ")
        $pt = New-Object SarhaWin+POINT
        $pt.X = [int]$xy[0]; $pt.Y = [int]$xy[1]
        $h = [SarhaWin]::WindowFromPoint($pt)
        $e = $A::FromPoint((New-Object System.Windows.Point([double]$xy[0], [double]$xy[1])))
      }
      $d = Describe $e
      $o = Owner $h
      $got = @{ kind = $d.kind; name = $d.name; password = $d.password; hwnd = $o.hwnd; window = $o.window; app = $o.app }
    } catch { }
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ at = $got }))
    [Console]::Out.Flush()
    continue
  }
  $out = New-Object System.Collections.Generic.List[object]
  $title = ""
  try {
    $parts = $line.Split(" ")
    $skip = New-Object System.Collections.Generic.HashSet[long]
    if ($parts.Length -gt 1) { foreach ($x in $parts[1].Split(",")) { if ($x) { [void]$skip.Add([long]$x) } } }
    $h = Front $skip
    if ($h -ne [IntPtr]::Zero) {
      $win = $A::FromHandle($h)
      $title = $win.Current.Name
      Grab $win "window" $out 160
    }
    $bar = [SarhaWin]::FindWindow("Shell_TrayWnd", $null)
    if ($bar -ne [IntPtr]::Zero) { Grab ($A::FromHandle($bar)) "taskbar" $out 200 }
  } catch { }
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 3 @{ title = $title; things = $out.ToArray() }))
  [Console]::Out.Flush()
}
