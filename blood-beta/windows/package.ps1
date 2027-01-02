param([switch]$Sign)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot\.."
$exe = 'out/app/Homebase Blood.exe'
$installer = 'out/Homebase-Blood-Windows-x64-Setup.exe'
$files = $exe, 'out/app/WebView2-LICENSE.txt', 'out/app/Blood-LICENSE.txt'
$version = (Get-Content ../desktop/package.json -Raw | ConvertFrom-Json).version
$flags = @('/V3', "/DVERSION=$version")
$cert = $null
function Set-BetaSignature([string]$File) {
    signtool.exe sign /sha1 $cert.Thumbprint /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $File
    $signature = Get-AuthenticodeSignature -FilePath $File
    if ($signature.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or
        !$signature.TimeStamperCertificate -or $signature.Status -in @('HashMismatch', 'NotSigned')) {
        throw "Signature or timestamp missing from $File"
    }
}

try {
    if ($Sign) {
        if ($env:GITHUB_REF -ne 'refs/heads/main' -or !$env:BLOOD_WINDOWS_PFX -or !$env:BLOOD_WINDOWS_PASSWORD) {
            throw 'The Windows signing environment is required'
        }
        $sdk = Get-ChildItem (Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin\*\x64\signtool.exe') |
            Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
        $env:PATH = "$($sdk.DirectoryName);$env:PATH"
        $pfx = Join-Path $env:RUNNER_TEMP "$([guid]::NewGuid()).pfx"
        try {
            [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:BLOOD_WINDOWS_PFX))
            $password = ConvertTo-SecureString $env:BLOOD_WINDOWS_PASSWORD -AsPlainText -Force
            # Only the ephemeral runner's personal store. Never install a trust root.
            $cert = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $password
        } finally {
            Remove-Item -LiteralPath $pfx -Force -ErrorAction SilentlyContinue
            Remove-Item Env:\BLOOD_WINDOWS_PFX, Env:\BLOOD_WINDOWS_PASSWORD -ErrorAction SilentlyContinue
        }
        $fingerprint = $cert.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
        if ($fingerprint -ne '6e62db6bcb7ad0171d351ff90c0b153cb5fa870e087f3f37fd6eb278ca2b21dd') { throw 'Unexpected signer' }
        [void](Export-Certificate -Cert $cert -FilePath "$PWD\out\Homebase-Blood-Beta.cer")
        Set-BetaSignature $exe
        $flags += "/DSIGNER=$($cert.Thumbprint)"
    } elseif ($env:GITHUB_REF -eq 'refs/heads/main') {
        throw 'CI must sign every package'
    }
    & .\out\nsis\nsis-3.13\makensis.exe @flags windows\installer.nsi
    if ($Sign) { Set-BetaSignature $installer }
} finally {
    if ($cert) { Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -DeleteKey -Force }
}

Compress-Archive -Path $files -DestinationPath 'out/Homebase-Blood-Windows-x64.zip' -CompressionLevel Optimal -Force
Get-Item $installer, 'out/Homebase-Blood-Windows-x64.zip', $exe | Select-Object Name, Length
