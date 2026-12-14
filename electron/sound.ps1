# Baaki programs (Chrome, Spotify, VLC...) ki awaaz: Vicky ya Sara bolein to dheemi, phir wapas jaisi thi.
# Chalu rehta hai. stdin par har line:
#   "duck <0-1> <pid,pid>"  jo program abhi baj rahe hain (Sara ke apne pid chhod kar) unki awaaz itni guna
#   "playing <pid,pid>"     kaun se program abhi awaaz chala rahe hain (pid:peak:volume)
#   "restore"               jitni dheemi ki thi, sab wapas (dheere-dheere)
# Har line ka jawab ek line JSON. stdin band = sab wapas, phir band.
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace SarhaSound {
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection {
    int GetCount(out int count);
    int Item(int index, out IMMDevice device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr a, int b, out IntPtr c);
    int GetSimpleAudioVolume(IntPtr a, int b, out IntPtr c);
    int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int count);
    int GetSession(int index, out IAudioSessionControl2 session);
  }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName(out IntPtr name);
    int SetDisplayName(IntPtr a, IntPtr b);
    int GetIconPath(out IntPtr a);
    int SetIconPath(IntPtr a, IntPtr b);
    int GetGroupingParam(out Guid g);
    int SetGroupingParam(IntPtr a, IntPtr b);
    int RegisterAudioSessionNotification(IntPtr a);
    int UnregisterAudioSessionNotification(IntPtr a);
    int GetSessionIdentifier(out IntPtr id);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid ctx);
    int GetMasterVolume(out float level);
  }
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioMeterInformation {
    int GetPeakValue(out float peak);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumerator { }

  public static class Mixer {
    static Dictionary<string, float> was = new Dictionary<string, float>();
    static Guid none = Guid.Empty;

    static IEnumerable<IAudioSessionControl2> Sessions() {
      var list = new List<IAudioSessionControl2>();
      var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
      IMMDeviceCollection devices;
      en.EnumAudioEndpoints(0, 1, out devices); // speakers, jo chalu hain
      int n; devices.GetCount(out n);
      var iid = typeof(IAudioSessionManager2).GUID;
      for (int i = 0; i < n; i++) {
        try {
          IMMDevice d; devices.Item(i, out d);
          object o; d.Activate(ref iid, 23, IntPtr.Zero, out o);
          IAudioSessionEnumerator se; ((IAudioSessionManager2)o).GetSessionEnumerator(out se);
          int c; se.GetCount(out c);
          for (int j = 0; j < c; j++) { IAudioSessionControl2 s; se.GetSession(j, out s); list.Add(s); }
        } catch { }
      }
      return list;
    }

    public static int Duck(float level, HashSet<uint> skip) {
      int done = 0;
      foreach (var s in Sessions()) {
        try {
          int state; s.GetState(out state);
          uint pid; s.GetProcessId(out pid);
          if (state != 1 || pid == 0 || skip.Contains(pid) || s.IsSystemSoundsSession() == 0) continue;
          float peak; ((IAudioMeterInformation)s).GetPeakValue(out peak);
          string id; s.GetSessionInstanceIdentifier(out id);
          if (peak < 0.002f && !was.ContainsKey(id)) continue; // chup hai: chhodo
          var vol = (ISimpleAudioVolume)s;
          float now; vol.GetMasterVolume(out now);
          if (!was.ContainsKey(id)) was[id] = now;
          vol.SetMasterVolume(Math.Min(now, was[id] * level), ref none);
          done++;
        } catch { }
      }
      return done;
    }

    public static List<string> Playing(HashSet<uint> skip) {
      // Abhi kaun-kaun bol/baj raha hai (Sara ke siwa): "pid:peak"
      var got = new List<string>();
      foreach (var s in Sessions()) {
        try {
          int state; s.GetState(out state);
          uint pid; s.GetProcessId(out pid);
          if (state != 1 || pid == 0 || skip.Contains(pid) || s.IsSystemSoundsSession() == 0) continue;
          float peak; ((IAudioMeterInformation)s).GetPeakValue(out peak);
          float vol; ((ISimpleAudioVolume)s).GetMasterVolume(out vol);
          got.Add(pid + ":" + peak.ToString("0.000") + ":" + vol.ToString("0.00"));
        } catch { }
      }
      return got;
    }

    public static int Restore(float step) {
      // step: 1 = poora wapas; 0.5 = aadha raasta (dheere wapas laane ke liye)
      int done = 0;
      foreach (var s in Sessions()) {
        try {
          string id; s.GetSessionInstanceIdentifier(out id);
          if (!was.ContainsKey(id)) continue;
          var vol = (ISimpleAudioVolume)s;
          float now; vol.GetMasterVolume(out now);
          vol.SetMasterVolume(now + (was[id] - now) * step, ref none);
          done++;
        } catch { }
      }
      if (step >= 1) was.Clear();
      return done;
    }
  }
}
"@

function Restore-All {
  foreach ($f in 0.35, 0.5, 1) { [void][SarhaSound.Mixer]::Restore($f); Start-Sleep -Milliseconds 90 }
}

try {
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $out = @{ ok = $true }
    try {
      $parts = $line.Split(" ")
      if ($parts[0] -eq "duck") {
        $skip = New-Object "System.Collections.Generic.HashSet[uint32]"
        if ($parts.Length -gt 2) { foreach ($p in $parts[2].Split(",")) { if ($p) { [void]$skip.Add([uint32]$p) } } }
        $out.ducked = [SarhaSound.Mixer]::Duck([float]$parts[1], $skip)
      } elseif ($parts[0] -eq "playing") {
        $skip = New-Object "System.Collections.Generic.HashSet[uint32]"
        if ($parts.Length -gt 1) { foreach ($p in $parts[1].Split(",")) { if ($p) { [void]$skip.Add([uint32]$p) } } }
        $out.playing = @([SarhaSound.Mixer]::Playing($skip))
      } elseif ($parts[0] -eq "restore") {
        Restore-All
      }
    } catch { $out = @{ ok = $false; error = $_.Exception.Message } }
    [Console]::Out.WriteLine((ConvertTo-Json -Compress $out))
    [Console]::Out.Flush()
  }
} finally {
  Restore-All # Sara band hui: kisi ki awaaz dheemi na reh jaaye
}
