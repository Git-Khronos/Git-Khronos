# Test only the verifier with an existing third-party fixture. Deriving
# pins from the file is deliberately NOT the publisher acceptance flow.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Expected a disposable hosted Windows runner'
}
$bin = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
$sdk = Get-ChildItem -LiteralPath $bin -Directory |
    Where-Object { $_.Name -match '^10\.0\.[0-9]+\.[0-9]+$' -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'x64\signtool.exe') -PathType Leaf) } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if (-not $sdk) { throw 'No x64 Windows SDK SignTool found' }
$check = Join-Path $PSScriptRoot 'check-windows-signature.ps1'
$fixture = Join-Path $env:ProgramFiles 'Git\cmd\git.exe'
$certificate = (Get-AuthenticodeSignature -LiteralPath $fixture).SignerCertificate
$expected = @{
    FilePath = $fixture
    FileSha256 = (Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash
    SignerCertificateSha256 = $certificate.GetCertHashString('SHA256')
    SdkVersion = $sdk.Name
}
$proof = & $check @expected -Verbose | ConvertFrom-Json
if ($proof.sha256 -ne $expected.FileSha256 -or $proof.signerCertificateSha256 -ne $expected.SignerCertificateSha256 -or
    $proof.timestampCertificateSha256 -notmatch '^[A-F0-9]{64}$' -or $proof.sdk -ne $sdk.Name) {
    throw 'Missing or inconsistent signature receipt'
}
Write-Output "Verified timestamped Git for Windows fixture using SDK $($proof.sdk); not a Git Khronos signature"

function ExpectFailure($Changes, $Reason) {
    $values = $expected.Clone()
    foreach ($key in $Changes.Keys) { $values[$key] = $Changes[$key] }
    try { & $check @values }
    catch {
        if ($_.Exception.Message -ne $Reason) { throw }
        Write-Output "Rejected fixture: $Reason"
        return
    }
    throw "Accepted an invalid fixture: $Reason"
}

ExpectFailure @{ FileSha256 = '0' * 64 } 'Unexpected executable SHA-256'
ExpectFailure @{ SignerCertificateSha256 = '0' * 64 } 'Unexpected publisher certificate SHA-256'
ExpectFailure @{ SdkVersion = '10.0.0.0' } 'Missing requested Windows SDK SignTool'
$unsigned = Join-Path $env:RUNNER_TEMP ("unsigned fixture " + [guid]::NewGuid() + ".exe")
[IO.File]::WriteAllText($unsigned, 'not a signed binary')
ExpectFailure @{
    FilePath = $unsigned
    FileSha256 = (Get-FileHash -LiteralPath $unsigned -Algorithm SHA256).Hash
} 'Expected a valid embedded Authenticode signature'
