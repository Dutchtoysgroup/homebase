# PowerShell 7, Windows SDK, Visual Studio C++ Build Tools, clang-cl and lld-link.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot\.."
New-Item -ItemType Directory -Force out | Out-Null
function Get-VerifiedArchive($Url, $Name, $Digest) {
    $archive = "out/$Name.zip"
    foreach ($source in $Url) {
        if ((Test-Path $archive) -and (Get-FileHash $archive).Hash -eq $Digest) { break }
        try {
            curl.exe --fail --silent --show-error --location --retry 2 --max-time 100 --output $archive $source
        } catch { Write-Warning "Could not retrieve $Name from $source" }
    }
    if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $Digest) { throw "Checksum mismatch: $Name" }
    Expand-Archive $archive -DestinationPath "out/$Name" -Force
}
Get-VerifiedArchive 'https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-windows-x86_64.zip' 'blood' 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
Get-VerifiedArchive 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' 'sdk' 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
$env:PATH = "$PWD\out\blood\bin;$env:ProgramFiles\LLVM\bin;$env:PATH"
$env:BLOOD_CPU = 'x86-64'
blood --version
node --import tsx prepare.mjs windows

# Link the WebView2 loader into the executable. No .NET host, loader DLL or
# external runtime files should be needed beside the system's Edge runtime.
# The runner's C++ headers ask for a newer Clang than it has. Only plain C++17 is used.
foreach ($name in 'host', 'login', 'update') {
    clang-cl.exe /nologo /std:c++17 /O1 /Gw /Gy /GR- /EHsc /MT /utf-8 /DNDEBUG /DUNICODE /D_UNICODE /D_ALLOW_COMPILER_AND_STL_VERSION_MISMATCH /Iout /Iout\sdk\build\native\include /c "windows\$name.cpp" "/Foout\$name.obj"
}
llvm-lib.exe /out:out\win\native\host.lib out\host.obj out\login.obj out\update.obj
Copy-Item out/sdk/build/native/x64/WebView2LoaderStatic.lib out/win/native/
Push-Location out/win
try {
    blood pkg lock
    blood check
    blood lint
    blood test
    blood build --release --opt s --lto full -o '..\app\Homebase Blood.exe'
} finally { Pop-Location }

Copy-Item out/sdk/LICENSE.txt out/app/WebView2-LICENSE.txt
Copy-Item ../desktop-blood/Blood-LICENSE.txt out/app
$exe = 'out/app/Homebase Blood.exe'
$imports = llvm-readobj.exe --coff-imports $exe
$imports | Select-String 'Name:'
Get-Item $exe | Select-Object Name, Length
$test = Start-Process $exe -ArgumentList '--test' -PassThru
if (!$test.WaitForExit(30000)) { $test.Kill(); throw 'Test timeout' }
if ($test.ExitCode -ne 0) { throw "Native test failed with exit code $($test.ExitCode)" }

# SourceForge can serve HTML instead of the archive on some runners. A mirror
# is acceptable only if it returns the exact same pinned NSIS distribution.
$mirrors = 'downloads', 'phoenixnap.dl', 'pilotfiber.dl', 'master.dl' | ForEach-Object {
    "https://$_.sourceforge.net/project/nsis/NSIS%203/3.13/nsis-3.13.zip"
}
Get-VerifiedArchive $mirrors 'nsis' 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8'

if ($imports -match 'MSVCP1\d\d|VCRUNTIME1\d\d|WebView2Loader|mscoree|HomebaseCore') {
    $imports | Select-String -Pattern 'VCRUNTIME|MSVCP' -Context 0,14
    throw 'Unexpected runtime dependency'
}
