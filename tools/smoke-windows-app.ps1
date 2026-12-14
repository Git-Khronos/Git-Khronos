# Hosted diagnostic only. This launches the local build, not an installer or shortcut.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $IsWindows) {
    throw 'Expected a disposable hosted Windows runner'
}

$exe = Get-Item -LiteralPath (Join-Path $PSScriptRoot '../target/release/git-khronos.exe')
if ($exe -isnot [IO.FileInfo] -or ($exe.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a regular release executable'
}
$digest = (Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash
if ($env:NSIS_INPUT_SHA256 -and $env:NSIS_INPUT_SHA256 -ne $digest) {
    throw 'Release executable changed since NSIS inspection'
}
$session = (Get-Process -Id $PID).SessionId
Write-Output "Runner: $env:ImageOS $env:RUNNER_ARCH; session: $session; executable SHA256: $digest"
if (-not [Environment]::UserInteractive -or $session -eq 0) {
    Write-Warning 'No interactive Windows session; native window and WebView2 checks NOT RUN'
    '### Windows launch not tested: no interactive session' >> $env:GITHUB_STEP_SUMMARY
    throw "Cannot qualify a window without an interactive desktop"
}
if (Get-Process -Name git-khronos -ErrorAction SilentlyContinue) {
    throw 'Refusing to activate an existing instance'
}

# Keep runtime profile and working files in the job's disposable temporary directory.
$root = Join-Path $env:RUNNER_TEMP ("Khronos smoke " + [guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
$start = [Diagnostics.ProcessStartInfo]::new($exe.FullName)
$start.UseShellExecute = $false
$start.WorkingDirectory = $root
$start.Environment['WEBVIEW2_USER_DATA_FOLDER'] = Join-Path $root 'WebView2'
$app = [Diagnostics.Process]::Start($start)
try {
    if ($app.SessionId -ne $session -or $app.MainModule.FileName -ne $exe.FullName) {
        throw 'Unexpected live executable or session'
    }
    $renderer = $null
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($app.WaitForExit(250)) { throw "Early exit: $($app.ExitCode)" }
        $app.Refresh()
        if ($app.MainWindowHandle -eq [IntPtr]::Zero -or !$app.Responding) { continue }
        # A browser elsewhere on this runner is not evidence for this application.
        $webviews = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND SessionId=$session"
        $browser = $webviews | Where-Object ParentProcessId -EQ $app.Id | Select-Object -First 1
        if (!$browser) { continue }
        $renderer = $webviews | Where-Object {
            $_.ParentProcessId -eq $browser.ProcessId -and $_.CommandLine -match '(?:^|\s)--type=renderer(?:\s|$)'
        } | Select-Object -First 1
        if ($renderer) { break }
    } while ($timer.Elapsed.TotalSeconds -lt 60)
    if (!$renderer) { throw "No responsive window and WebView2 renderer within 60s; window=$($app.MainWindowHandle)" }
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($browser.ExecutablePath).FileVersion
    Write-Output "Application PID $($app.Id); window $($app.MainWindowHandle); WebView2 $version browser PID $($browser.ProcessId); renderer PID $($renderer.ProcessId)"
    $handle = $app.MainWindowHandle
    & powershell.exe -NoProfile -NonInteractive -File "$PSScriptRoot/wait-windows-welcome.ps1" -ApplicationId $app.Id -WindowHandle $handle.ToInt64()
    if ($LASTEXITCODE) { throw 'Could not confirm welcome screen readiness' }
    $app.Refresh()
    if ($app.MainWindowHandle -ne $handle -or !$app.Responding -or !$app.CloseMainWindow()) {
        throw 'Could not request close on the original responsive window'
    }
    if (!$app.WaitForExit(15000)) {
        $app.Refresh()
        Write-Output "After close: window $($app.MainWindowHandle); title $($app.MainWindowTitle); responsive $($app.Responding)"
        Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id)" | Select-Object Name, ProcessId
        throw 'Process still running 15 seconds after close'
    }
    if ($app.ExitCode -ne 0) { throw "Abnormal exit: $($app.ExitCode)" }
    Write-Output 'Clean close after welcome screen readiness'
    if ((Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash -ne $digest) {
        throw 'Executable changed during observation'
    }
    "### Windows build smoke: responsive window, WebView2 $version renderer and clean close (not installer acceptance)" >> $env:GITHUB_STEP_SUMMARY
} finally {
    if (!$app.HasExited) { $app.Kill($true) }
    $app.Dispose()
}
