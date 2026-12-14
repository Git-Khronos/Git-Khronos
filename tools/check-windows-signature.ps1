# Read-only identity gate. Supply both pins from the approved release record,
# never from the installer or an adjacent file in the download directory.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$FilePath,
    [Parameter(Mandatory)][ValidatePattern('\A[0-9A-Fa-f]{64}\z')][string]$FileSha256,
    [Parameter(Mandatory)][ValidatePattern('\A[0-9A-Fa-f]{64}\z')][string]$SignerCertificateSha256,
    [Parameter(Mandatory)][ValidatePattern('\A10\.0\.[0-9]+\.[0-9]+\z')][string]$SdkVersion
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Expected a native Windows host' }
$item = Get-Item -LiteralPath $FilePath -Force
if ($item -isnot [IO.FileInfo] -or $item.Extension -ine '.exe' -or
    ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a regular Windows executable'
}
$tool = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) "Windows Kits\10\bin\$SdkVersion\x64\signtool.exe"
function CertificateDigest([Security.Cryptography.X509Certificates.X509Certificate2]$Certificate) {
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($hasher.ComputeHash($Certificate.RawData)).Replace('-', '') }
    finally { $hasher.Dispose() }
}

# Keep this exact file open without write or delete sharing across both
# Windows checks. The report does not authorize a later replacement.
$stream = [IO.File]::Open($item.FullName, 'Open', 'Read', 'Read')
try {
    $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
    if ($digest -ine $FileSha256) { throw 'Unexpected executable SHA-256' }
    $signature = Get-AuthenticodeSignature -LiteralPath $item.FullName
    if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or
        -not $signature.SignerCertificate) {
        throw 'Expected a valid embedded Authenticode signature'
    }
    $signer = CertificateDigest $signature.SignerCertificate
    if ($signer -ine $SignerCertificateSha256) { throw 'Unexpected publisher certificate SHA-256' }
    if (-not $signature.TimeStamperCertificate) { throw 'Missing Authenticode timestamp' }
    if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw 'Missing requested Windows SDK SignTool' }
    # Keep verbose SDK diagnostics separate from the machine-readable receipt.
    # SignTool returns 2 for warnings, including an absent timestamp with /tw.
    & $tool verify /pa /all /v /tw $item.FullName | ForEach-Object { Write-Verbose $_ }
    if ($LASTEXITCODE -ne 0) { throw "SignTool reported a warning or failure ($LASTEXITCODE)" }
    if ((Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash -ine $digest) {
        throw 'Executable changed during verification'
    }
    [ordered]@{
        file = $item.Name
        sha256 = $digest
        signer = $signature.SignerCertificate.Subject
        signerCertificateSha256 = $signer
        timestampCertificateSha256 = CertificateDigest $signature.TimeStamperCertificate
        sdk = $SdkVersion
        signToolSha256 = (Get-FileHash -LiteralPath $tool -Algorithm SHA256).Hash
    } | ConvertTo-Json
}
finally { $stream.Dispose() }
