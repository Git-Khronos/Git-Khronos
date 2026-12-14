#requires -Version 7.0
[CmdletBinding(DefaultParameterSetName='Live')]
param(
    [Parameter(Mandatory, ParameterSetName='Live')][string]$Executable,
    [Parameter(Mandatory, ParameterSetName='Live')][string]$Shortcut,
    [Parameter(Mandatory, ParameterSetName='Live')][int]$ProcessId,
    [Parameter(Mandatory, ParameterSetName='Live')][datetimeoffset]$NotBefore,
    [Parameter(Mandatory, ParameterSetName='Live')][string]$FileSha256,
    [Parameter(Mandatory, ParameterSetName='Removed')][string]$LaunchReceipt,
    [Parameter(Mandatory, ParameterSetName='Removed')][string]$ReceiptSha256
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Expected native Windows' }
. (Join-Path $PSScriptRoot 'windows-launch-evidence.ps1')

if ($PSCmdlet.ParameterSetName -eq 'Removed') {
    $bytes = [IO.File]::ReadAllBytes($LaunchReceipt)
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $actual = [BitConverter]::ToString($hasher.ComputeHash($bytes)).Replace('-', '') }
    finally { $hasher.Dispose() }
    if ($actual -ine $ReceiptSha256) { throw 'Launch receipt hash mismatch' }
    $record = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
    if ($record.sha256 -notmatch '\A[0-9A-Fa-f]{64}\z' -or $record.processId -le 0 -or
        [datetimeoffset]$record.startedUtc -gt [datetimeoffset]$record.observedUtc) {
        throw 'Invalid launch evidence'
    }
    $Executable = $record.executable
    $Shortcut = $record.shortcut
}
foreach ($path in @($Executable, $Shortcut)) {
    if ($path -notmatch '^[A-Za-z]:\\' -or [IO.Path]::GetFullPath($path) -cne $path) {
        throw 'Expected canonical local paths'
    }
}
if ([IO.Path]::GetFileName($Executable) -ine 'git-khronos.exe' -or
    [IO.Path]::GetExtension($Shortcut) -ine '.lnk') { throw 'Unexpected application or shortcut name' }
$roots = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'))
if (-not ($roots | Where-Object { $_ -and $Shortcut.StartsWith($_ + '\', [StringComparison]::OrdinalIgnoreCase) })) {
    throw 'Expected a Start menu Programs shortcut'
}
if ($PSCmdlet.ParameterSetName -eq 'Live') {
    Get-LaunchEvidence -Executable $Executable -Shortcut $Shortcut -ProcessId $ProcessId `
        -NotBefore $NotBefore -FileSha256 $FileSha256 | ConvertTo-Json
} else {
    Assert-LaunchRemoved -Executable $Executable -Shortcut $Shortcut
    [ordered]@{
        executable = $Executable
        shortcut = $Shortcut
        receiptSha256 = $actual
        absentUtc = [datetime]::UtcNow.ToString('o')
    } | ConvertTo-Json
}
