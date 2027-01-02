$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot\.."
New-Item -ItemType Directory -Force out | Out-Null
function Get-VerifiedArchive($Url, $Name, $Digest) {
    Invoke-WebRequest $Url -OutFile "out/$Name.zip"
    if ((Get-FileHash "out/$Name.zip" -Algorithm SHA256).Hash -ne $Digest) { throw "Checksum mismatch: $Name" }
    Expand-Archive "out/$Name.zip" -DestinationPath "out/$Name" -Force
}
Get-VerifiedArchive 'https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-windows-x86_64.zip' 'blood' 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
Get-VerifiedArchive 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' 'sdk' 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
$env:PATH = "$PWD\out\blood\bin;$env:ProgramFiles\LLVM\bin;$env:PATH"
$env:BLOOD_CPU = 'x86-64'
blood --version
node --import tsx prepare.mjs windows

Copy-Item out/sdk/build/native/x64/WebView2Loader.dll out/app
Copy-Item out/sdk/lib/net462/Microsoft.Web.WebView2.Core.dll,out/sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll out/app
Copy-Item out/sdk/LICENSE.txt out/app/WebView2-LICENSE.txt
Copy-Item ../desktop-blood/Blood-LICENSE.txt out/app
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 /platform:x64 /optimize+ /win32icon:out\Homebase.ico '/out:out\app\Homebase Blood.exe' /reference:out\app\Microsoft.Web.WebView2.Core.dll /reference:out\app\Microsoft.Web.WebView2.WinForms.dll windows\Homebase.cs out\Labels.cs
function Test-HomebaseBinary($Program, $Mode) {
    $process = Start-Process -FilePath $Program -ArgumentList $Mode -PassThru
    if (!$process.WaitForExit(60000)) { $process.Kill(); throw "Timeout: $Mode" }
    if ($process.ExitCode -ne 0) { throw "$Mode exit code $($process.ExitCode)" }
    Write-Host "Passed $Mode"
}
Test-HomebaseBinary 'out/app/Homebase Blood.exe' '--test'
Compress-Archive -Path 'out/app/*' -DestinationPath 'out/Homebase-Blood-Windows-x64.zip' -Force
& "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" /Qp windows\installer.iss
if ($env:GITHUB_ACTIONS) {
    $setup = Start-Process 'out/Homebase-Blood-Windows-x64-Setup.exe' -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -PassThru -Wait
    if ($setup.ExitCode -ne 0) { throw 'Installation failed' }
    $installed = "$env:LOCALAPPDATA\Programs\Homebase Blood\Homebase Blood.exe"
    Test-HomebaseBinary $installed '--test'
    if (!(Test-Path "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe")) {
        Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile 'out/webview.exe'
        $signature = Get-AuthenticodeSignature 'out/webview.exe'
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation,') { throw 'Invalid WebView2 signature' }
        Start-Process 'out/webview.exe' -ArgumentList '/silent /install' -Wait
    }
    Test-HomebaseBinary $installed '--smoke'
}
