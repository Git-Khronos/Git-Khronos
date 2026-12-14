# Shared by the read-only installed gate and its disposable Windows fixture.
function Get-LaunchEvidence {
    param(
        [Parameter(Mandatory)][string]$Executable,
        [Parameter(Mandatory)][string]$Shortcut,
        [Parameter(Mandatory)][int]$ProcessId,
        [Parameter(Mandatory)][datetimeoffset]$NotBefore,
        [Parameter(Mandatory)][ValidatePattern('\A[0-9A-Fa-f]{64}\z')][string]$FileSha256
    )
    $app = Get-Item -LiteralPath $Executable -Force -ErrorAction Stop
    $link = Get-Item -LiteralPath $Shortcut -Force -ErrorAction Stop
    foreach ($item in @($app, $link)) {
        if ($item -isnot [IO.FileInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Expected regular application and shortcut files'
        }
    }
    if ($app.Extension -ine '.exe' -or $link.Extension -ine '.lnk') { throw 'Unexpected file type' }
    $shell = New-Object -ComObject WScript.Shell
    # Reading an existing shortcut only. Never invoke the target or save the link.
    $entry = $shell.CreateShortcut($link.FullName)
    if (![string]::Equals($entry.TargetPath, $app.FullName, [StringComparison]::OrdinalIgnoreCase) -or $entry.Arguments) {
        throw 'Unexpected launcher target or arguments'
    }
    $live = Get-Process -Id $ProcessId -ErrorAction Stop
    try {
        $started = $live.StartTime.ToUniversalTime()
        if ($started -lt $NotBefore.UtcDateTime) { throw 'Process predates launch observation' }
        $livePath = $live.MainModule.FileName
        if (![string]::Equals($livePath, $app.FullName, [StringComparison]::OrdinalIgnoreCase)) {
            throw 'Unexpected live executable'
        }
        # Shell link resolution can change casing. Verify every distinct
        # spelling as well, including on case-sensitive directories.
        foreach ($path in (@($app.FullName, $entry.TargetPath, $livePath) | Sort-Object -Unique -CaseSensitive)) {
            $digest = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
            if ($digest -ine $FileSha256) { throw 'Unexpected installed executable hash' }
        }
        if ($live.HasExited) { throw 'Application exited during observation' }
        [ordered]@{
            executable = $app.FullName
            shortcut = $link.FullName
            sha256 = $digest
            processId = $ProcessId
            startedUtc = $started.ToString('o')
            observedUtc = [datetime]::UtcNow.ToString('o')
        }
    } finally { $live.Dispose() }
}

function Assert-LaunchRemoved {
    param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Shortcut)
    foreach ($path in @($Executable, $Shortcut)) {
        try {
            $null = Get-Item -LiteralPath $path -Force -ErrorAction Stop
            throw 'Application or launcher still present'
        } catch [System.Management.Automation.ItemNotFoundException] {
            # Access failures and other errors must not count as absence.
        }
    }
    $name = [IO.Path]::GetFileNameWithoutExtension($Executable)
    if (Get-Process -ErrorAction Stop | Where-Object ProcessName -EQ $name) {
        throw 'Application process still present'
    }
}
