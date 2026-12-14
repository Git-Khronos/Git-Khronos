# Temporary links only; nothing is added to the Start menu or executed via a link.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $IsWindows) {
    throw 'Expected a disposable hosted Windows runner'
}
. (Join-Path $PSScriptRoot 'windows-launch-evidence.ps1')
$gate = Join-Path $PSScriptRoot 'check-windows-launch.ps1'
function Reject([scriptblock]$Action, [string]$Reason) {
    try { & $Action }
    catch {
        if ($_.Exception.Message -ne $Reason) { throw }
        Write-Output "Rejected fixture: $Reason"
        return
    }
    throw "Accepted an invalid fixture: $Reason"
}

$root = Join-Path $env:RUNNER_TEMP ("launch fixture " + [guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
$link = Join-Path $root 'temporary link.lnk'
$hostExe = (Get-Process -Id $PID).MainModule.FileName
$expected = @{
    Executable = $hostExe
    Shortcut = $link
    ProcessId = $PID
    NotBefore = [datetimeoffset]::UnixEpoch
    FileSha256 = (Get-FileHash -LiteralPath $hostExe -Algorithm SHA256).Hash
}
$shell = New-Object -ComObject WScript.Shell
$entry = $shell.CreateShortcut($link)
$entry.TargetPath = $hostExe
$entry.Save()
Write-Output "Process: $hostExe; shortcut: $($shell.CreateShortcut($link).TargetPath)"
$proof = Get-LaunchEvidence @expected
if ($proof.processId -ne $PID -or $proof.sha256 -ne $expected.FileSha256 -or
    $proof.shortcut -cne $link) { throw 'Incorrect launch receipt' }
Write-Output 'Matched local shortcut, process start, path and executable hash'
Reject { & $gate @expected } 'Unexpected application or shortcut name'
$bad = $expected.Clone()
$bad.Executable = Join-Path $root 'git-khronos.exe'
Reject { & $gate @bad } 'Expected a Start menu Programs shortcut'
$bad = $expected.Clone()
$bad.NotBefore = [datetimeoffset]::UtcNow.AddMinutes(1)
Reject { Get-LaunchEvidence @bad } 'Process predates launch observation'
$bad = $expected.Clone()
$bad.FileSha256 = '0' * 64
Reject { Get-LaunchEvidence @bad } 'Unexpected installed executable hash'
$entry.Arguments = 'unexpected'
$entry.Save()
Reject { Get-LaunchEvidence @expected } 'Unexpected launcher target or arguments'
$entry.Arguments = ''
$entry.TargetPath = Join-Path $env:WINDIR 'System32\whoami.exe'
$entry.Save()
Reject { Get-LaunchEvidence @expected } 'Unexpected launcher target or arguments'
$bad = $expected.Clone()
$bad.Executable = $entry.TargetPath
Reject { Get-LaunchEvidence @bad } 'Unexpected live executable'
$absent = Join-Path $root 'absent-fixture.exe'
Reject { Assert-LaunchRemoved $absent $link } 'Application or launcher still present'
Remove-Item -LiteralPath $link
Reject { Assert-LaunchRemoved $hostExe $link } 'Application or launcher still present'
Reject { Assert-LaunchRemoved (Join-Path $root 'pwsh.exe') $link } 'Application process still present'
Assert-LaunchRemoved $absent $link
Write-Output 'Confirmed absence of both temporary paths and matching processes'

# Check the public removal command against known-absent paths, without
# creating a Start menu entry or claiming an uninstall took place.
$record = Join-Path $root 'observation.json'
$proof.executable = Join-Path $root 'git-khronos.exe'
$proof.shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) ("absent " + [guid]::NewGuid() + ".lnk")
$proof | ConvertTo-Json | Set-Content -LiteralPath $record -Encoding utf8
$pin = (Get-FileHash -LiteralPath $record -Algorithm SHA256).Hash
$removed = & $gate -LaunchReceipt $record -ReceiptSha256 $pin | ConvertFrom-Json
if ($removed.receiptSha256 -ne $pin -or $removed.executable -cne $proof.executable) {
    throw 'Removal evidence did not match the recorded observation'
}
Add-Content -LiteralPath $record -Value ' '
Reject { & $gate -LaunchReceipt $record -ReceiptSha256 $pin } 'Launch receipt hash mismatch'
