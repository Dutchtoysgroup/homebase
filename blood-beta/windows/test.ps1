param([switch]$Benchmark, [switch]$Unsigned)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$env:GITHUB_ACTIONS) { throw 'Run this installation test on a fresh CI runner' }
Set-Location "$PSScriptRoot\.."
function Test-HomebaseBinary([string]$Program, [string]$Mode) {
    $process = Start-Process -FilePath $Program -ArgumentList $Mode -PassThru
    if (!$process.WaitForExit(60000)) { $process.Kill(); throw "Timeout: $Mode" }
    if ($process.ExitCode -ne 0) { throw "$Mode exit code $($process.ExitCode)" }
    Write-Host "Passed $Program $Mode"
}
if (!(Test-Path (Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\EdgeWebView\Application\*\msedgewebview2.exe'))) {
    Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile 'out/webview.exe'
    $signature = Get-AuthenticodeSignature 'out/webview.exe'
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation,') {
        throw 'Invalid WebView2 signature'
    }
    Test-HomebaseBinary 'out/webview.exe' '/silent /install'
}
$dir = "$env:LOCALAPPDATA\Programs\Homebase Blood"
$installed = "$dir\Homebase Blood.exe"
$setup = 'out/Homebase-Blood-Windows-x64-Setup.exe'
if ($Benchmark) {
    $baseline = 'out/baseline/Homebase-Blood-Windows-x64-Setup.exe'
    if ((Get-FileHash $baseline).Hash -ne '7ae069f7c8a453706bd7c2c6062bcdf526ceff0408e870c44b54a5bf09d191f4') {
        throw 'Invalid 0.1 baseline'
    }
    Test-HomebaseBinary $baseline '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
    Test-HomebaseBinary $installed '--test'
}
Test-HomebaseBinary $setup '/S'
if (!$Unsigned) {
    $signer = (Get-AuthenticodeSignature $setup).SignerCertificate
    foreach ($file in @($installed, "$dir\Uninstall.exe")) {
        $signature = Get-AuthenticodeSignature $file
        if ($signature.SignerCertificate.Thumbprint -ne $signer.Thumbprint -or !$signature.TimeStamperCertificate -or
            $signature.Status -in @('HashMismatch', 'NotSigned')) { throw "Invalid installed signature in $file" }
    }
}
if ((Get-FileHash $installed).Hash -ne (Get-FileHash 'out/app/Homebase Blood.exe').Hash) { throw 'Installer changed the app' }
if (Test-Path "$dir\*.dll") { throw 'Redundant DLLs after upgrade' }
Copy-Item "$dir\Uninstall.exe" out/Uninstall.exe
Test-HomebaseBinary $installed '--test'
Test-HomebaseBinary $installed '--smoke'
# Update a running app from the tray: the installer stops it and starts the new one.
$running = Start-Process $installed -PassThru
for ($i = 0; $i -lt 40 -and !$running.MainWindowHandle; ++$i) { Start-Sleep -Milliseconds 250; $running.Refresh() }
Test-HomebaseBinary $setup '/S /RELAUNCH'
if (!$running.HasExited) { throw 'The installer did not stop the running app' }
for ($i = 0; $i -lt 40 -and !($new = Get-Process 'Homebase Blood' -ErrorAction SilentlyContinue); ++$i) { Start-Sleep -Milliseconds 250 }
if (!$new) { throw 'The app did not restart after the update' }
$new | Stop-Process -Force
$new | Wait-Process
Expand-Archive out/Homebase-Blood-Windows-x64.zip out/portable -Force
Test-HomebaseBinary 'out/portable/Homebase Blood.exe' '--test'
if ($Benchmark) {
    $archive = 'out/baseline/Homebase-Blood-Windows-x64.zip'
    if ((Get-FileHash $archive).Hash -ne '1943ffc74bfdda18aabbf5b80595ba537e315b2f89c1b6c006768c7e445e623d') {
        throw 'Invalid portable baseline'
    }
    Expand-Archive $archive out/old -Force
    & "$PSScriptRoot\benchmark.ps1" -Baseline "$PWD\out\old\Homebase Blood.exe" -Candidate $installed
}
# The special NSIS last argument runs in place so the test can wait for cleanup.
$copy = Join-Path $env:RUNNER_TEMP 'test-uninstall.exe'
Copy-Item "$dir\Uninstall.exe" $copy
Test-HomebaseBinary $copy "/S _?=$dir"
if (Test-Path $installed) { throw 'Uninstall left the executable installed' }
Test-HomebaseBinary $setup '/S'
Test-HomebaseBinary $installed '--test'
