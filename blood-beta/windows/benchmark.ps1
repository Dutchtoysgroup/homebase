param([string]$Baseline, [string]$Candidate)
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'Use an isolated Windows runner' }
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowProbe {
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd, int command);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
}
'@
function Measure-ProcessTree($Process) {
    $Process.Refresh()
    $descendants = @($Process.Id)
    $children = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" |
        Select-Object ProcessId, ParentProcessId
    # Only the WebView2 processes belonging to the app under test.
    do {
        $more = @($children | Where-Object { $descendants -contains $_.ParentProcessId -and $descendants -notcontains $_.ProcessId })
        foreach ($child in $more) { $descendants += $child.ProcessId }
    } while ($more.Count)
    $processes = Get-Process -Id $descendants -ErrorAction SilentlyContinue
    if (@($processes).Count -lt 2) { throw 'No WebView2 process tree' }
    [pscustomobject]@{
        Private = $Process.PrivateMemorySize64
        Resident = $Process.WorkingSet64
        PrivateTree = ($processes | Measure-Object PrivateMemorySize64 -Sum).Sum
        Processes = @($processes).Count
        CpuMs = [math]::Round($Process.TotalProcessorTime.TotalMilliseconds)
    }
}
function Measure-Window([string]$File, [int]$Round, [string]$Version) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $process = [Diagnostics.Process]::Start($File)
    try {
        do {
            $process.Refresh()
            if ($clock.ElapsedMilliseconds -gt 20000 -or $process.HasExited) { throw 'Window start failed' }
            $window = $process.MainWindowHandle
            # IntPtr.Zero is truthy in PowerShell. Wait for the visible main
            # window of this process, not just for a non-null IntPtr object.
            if ($window -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 5 }
        } until ($window -ne [IntPtr]::Zero)
        if ($process.MainWindowTitle -ne 'Homebase Blood') { throw 'Unexpected window' }
        $shown = $clock.ElapsedMilliseconds
        Start-Sleep -Seconds 5
        $open = Measure-ProcessTree $process
        [void][WindowProbe]::ShowWindowAsync($window, 6)
        Start-Sleep -Seconds 3
        if (![WindowProbe]::IsIconic($window)) { throw 'Minimize failed' }
        $hidden = Measure-ProcessTree $process
        [void][WindowProbe]::ShowWindowAsync($window, 9)
        Start-Sleep -Milliseconds 500
        if ([WindowProbe]::IsIconic($window)) { throw 'Restore failed' }
        [pscustomobject]@{Version=$Version; Round=$Round; WindowMs=$shown; Visible=$open; Minimized=$hidden}
    } finally {
        if (!$process.HasExited) {
            [void]$process.CloseMainWindow()
            if (!$process.WaitForExit(6000)) { $process.Kill(); throw 'Window close failed' }
        }
        $process.Dispose()
        Start-Sleep -Milliseconds 900
    }
}
$rows = foreach ($round in 0..7) {
    $order = if ($round % 2) { '0.1', '0.2' } else { '0.2', '0.1' }
    foreach ($version in $order) {
        $file = if ($version -eq '0.1') { $Baseline } else { $Candidate }
        $row = Measure-Window $file $round $version
        Write-Host ($row | ConvertTo-Json -Compress)
        if ($round) { $row }
    }
}
$rows | ConvertTo-Json -Depth 4 | Set-Content out/windows-benchmark.json
