# Test only the inspected output of this same disposable build job.
# Never use this as a release verifier or point it at a downloaded package.
#requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_EVENT_NAME -ne 'workflow_dispatch' -or $env:GITHUB_REPOSITORY -ne 'Git-Khronos/Git-Khronos' -or
    $env:GITHUB_REF -notin @('refs/heads/dev', 'refs/heads/main') -or ![Environment]::UserInteractive) {
    throw 'Only supported on an interactive disposable Windows hosted runner'
}
$record = Get-Content -Raw -LiteralPath 'inspection.json' | ConvertFrom-Json -AsHashtable
$version = (Get-Content -Raw -LiteralPath 'apps/desktop/src-tauri/tauri.conf.json' | ConvertFrom-Json).version
if ($record.source -ne $env:GITHUB_SHA -or $record.run -ne $env:GITHUB_RUN_ID -or
    $record.attempt -ne $env:GITHUB_RUN_ATTEMPT -or $record.applicationInputSha256 -ne $env:NSIS_INPUT_SHA256 -or
    $version -notmatch '^\d+\.\d+\.\d+$' -or $record.installer -cne "Git Khronos_${version}_x64-setup.exe") {
    throw 'Expected the inspected installer from this job'
}
$installer = (Resolve-Path -LiteralPath "target/release/bundle/nsis/$($record.installer)").Path
$location = Join-Path $env:LOCALAPPDATA 'Git Khronos'
$exe = Join-Path $location 'git-khronos.exe'
$remove = Join-Path $location 'uninstall.exe'
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Git Khronos'
$programs = [Environment]::GetFolderPath('Programs')
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Git Khronos.lnk'
function StartMenuLinks {
    Get-ChildItem -LiteralPath $programs -Filter 'Git Khronos.lnk' -File -Recurse -Force
}
if ((Test-Path -LiteralPath $location) -or (Test-Path -LiteralPath $registry) -or
    (Test-Path -LiteralPath $desktopLink) -or @(StartMenuLinks).Count -or
    (Get-Process -Name git-khronos -ErrorAction SilentlyContinue)) {
    throw 'Expected no prior installation, shortcut or process'
}
function RequireHash([string]$Path, [string]$Expected) {
    $file = Get-Item -LiteralPath $Path
    if ($file -isnot [IO.FileInfo] -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "Unexpected file: $Path"
    }
}

$fixture = Join-Path $env:RUNNER_TEMP ("Khronos test " + [guid]::NewGuid())
$repo = Join-Path $fixture 'owned checkout'
New-Item -ItemType Directory -Path $repo | Out-Null
function RepoGit {
    $result = & git -C $repo @args
    if ($LASTEXITCODE) { throw "Git failed: $args" }
    return $result
}
$baseline = 'Owned baseline ' + [guid]::NewGuid().ToString('N').Substring(0,8)
$selected = Join-Path $repo 'selected file.txt'
$control = Join-Path $repo 'control.txt'
RepoGit init -q -b main
RepoGit config core.autocrlf false
[IO.File]::WriteAllText($selected, "original`n")
[IO.File]::WriteAllText($control, "control`n")
RepoGit add --chmod=-x -- 'selected file.txt' control.txt
RepoGit -c user.name=Tester -c user.email=tester@example.invalid -c commit.gpgsign=false commit -qm $baseline
$head = RepoGit rev-parse HEAD
$original = RepoGit rev-parse HEAD:control.txt
[IO.File]::WriteAllText($selected, "selected edit`n")
[IO.File]::WriteAllText($control, "other edit`n")
$staged = RepoGit hash-object --no-filters 'selected file.txt'
$other = RepoGit hash-object --no-filters control.txt
function CheckStaging {
    if ((RepoGit symbolic-ref HEAD) -cne 'refs/heads/main' -or (RepoGit rev-parse HEAD) -ne $head -or
        (RepoGit rev-parse ':selected file.txt') -ne $staged -or (RepoGit rev-parse ':control.txt') -ne $original -or
        (RepoGit hash-object --no-filters 'selected file.txt') -ne $staged -or
        (RepoGit hash-object --no-filters control.txt) -ne $other -or
        ((RepoGit diff --cached --name-only) -join ',') -cne 'selected file.txt' -or
        ((RepoGit diff --name-only) -join ',') -cne 'control.txt' -or
        @(RepoGit ls-files --others --exclude-standard).Count) { throw 'Unexpected index or checkout state' }
    Write-Output "Verified HEAD $head selected index $staged untouched control $original"
}
Get-CimInstance Win32_OperatingSystem | Format-List Caption,Version,BuildNumber
git --version
RequireHash $installer $record.sha256
Write-Output "Rehearsal only: $($record.source) installer $($record.sha256)"
$install = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "Install failed: $($install.ExitCode)" }
$entry = Get-ItemProperty -LiteralPath $registry
if ($entry.DisplayVersion -ne $version -or $entry.UninstallString.Trim('"') -ine $remove -or
    $entry.InstallLocation.Trim('"') -ine $location) { throw 'Unexpected uninstall registration' }
RequireHash $exe $record.applicationInputSha256
$uninstallHash = (Get-FileHash -LiteralPath $remove).Hash
Write-Output "Per-user registration and installed executable matched; uninstaller SHA256 $uninstallHash"
$receipt = Join-Path $fixture 'launch.json'
$receiptHash = $null
$process = $null
try {
    foreach ($name in $record.files.Keys) {
        if ($name.StartsWith('notices/')) { RequireHash (Join-Path $location $name) $record.files[$name] }
    }
    $links = @(StartMenuLinks)
    if ($links.Count -ne 1) { throw "Expected one Start menu shortcut, got $($links.Count)" }
    $shortcut = $links[0].FullName
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
    if ($link.TargetPath -ine $exe -or $link.Arguments) { throw 'Unexpected shortcut target' }
    $before = [datetimeoffset]::UtcNow
    Start-Process -FilePath $shortcut
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $apps = @(Get-Process -Name git-khronos -ErrorAction SilentlyContinue)
        if ($apps.Count -eq 1) { break }
        Start-Sleep -Milliseconds 200
    } while ($timer.Elapsed.TotalSeconds -lt 30)
    if ($apps.Count -ne 1) { throw 'No unique shortcut process' }
    $process = $apps[0]
    $null = $process.Handle
    $launch = & "$PSScriptRoot/check-windows-launch.ps1" -Executable $exe -Shortcut $shortcut -ProcessId $process.Id -NotBefore $before -FileSha256 $record.applicationInputSha256
    $launch | Set-Content -LiteralPath $receipt -Encoding utf8NoBOM
    $receiptHash = (Get-FileHash -LiteralPath $receipt).Hash
    Write-Output $launch
    & powershell.exe -NoProfile -NonInteractive -File "$PSScriptRoot/windows-owned-checkout.ps1" -ApplicationId $process.Id -Repository $repo -Baseline $baseline
    if ($LASTEXITCODE) { throw 'Installed checkout UI failed' }
    if (!$process.WaitForExit(15000) -or $process.ExitCode -ne 0) { throw 'No normal app exit' }
    CheckStaging
} finally {
    # Never run an untrusted registry command. Only the installed uninstaller in this clean VM.
    if (!$process -or $process.WaitForExit(15000)) {
        RequireHash $remove $uninstallHash
        $uninstall = Start-Process -FilePath $remove -ArgumentList '/S' -Wait -PassThru
        if ($uninstall.ExitCode -ne 0) { throw "Removal failed: $($uninstall.ExitCode)" }
        if ($receiptHash) {
            & "$PSScriptRoot/check-windows-launch.ps1" -LaunchReceipt $receipt -ReceiptSha256 $receiptHash
        }
        foreach ($path in @($registry, $desktopLink, $exe, $remove)) {
            if (Test-Path -LiteralPath $path) { throw "Surviving entry: $path" }
        }
        if (@(StartMenuLinks).Count) { throw 'Start menu shortcut survived uninstall' }
        Write-Output 'Uninstall and registration removal verified'
    }
}
CheckStaging
RequireHash $installer $record.sha256
$record['installedWorkflow'] = @{
    check = 'shortcut-open-selective-stage-uninstall-v1'
    installerSha256 = $record.sha256
    executableSha256 = $record.applicationInputSha256
    launchReceiptSha256 = $receiptHash
}
$record | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath 'inspection.json' -Encoding utf8NoBOM
Write-Output 'Installed checkout rehearsal passed (not signed release acceptance)'
