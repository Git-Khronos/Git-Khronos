# Windows PowerShell includes the desktop UI Automation assemblies. Search only
# the application window, not any other web browser or desktop on this host.
param([int]$ApplicationId)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
# Process.MainWindowHandle can identify the single-instance helper, not the UI.
$owned = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ProcessIdProperty, $ApplicationId)
$button = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
$timer = [Diagnostics.Stopwatch]::StartNew()
$seen = @{}
do {
    $windows = [Windows.Automation.AutomationElement]::RootElement.FindAll(
        [Windows.Automation.TreeScope]::Children, $owned)
    foreach ($window in $windows) {
        $info = $window.Current
        $handle = $info.NativeWindowHandle
        if (!$seen.ContainsKey($handle)) {
            Write-Output "Window $handle class: $($info.ClassName); title: $($info.Name)"
            $seen[$handle] = $true
        }
        if (!$handle -or $info.IsOffscreen -or !$info.IsEnabled -or $info.Name -notlike '*Git Khronos*') { continue }
        $controls = $window.FindAll([Windows.Automation.TreeScope]::Descendants, $button)
        foreach ($control in $controls) {
            if ($control.Current.Name -notlike 'Open repository*' -or $control.Current.IsOffscreen -or !$control.Current.IsEnabled) { continue }
            Write-Output "Open repository button visible and enabled in window $handle at $($timer.ElapsedMilliseconds) ms"
            $pattern = $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
            if ($window.Current.ProcessId -ne $ApplicationId) { throw 'Unexpected window owner' }
            $pattern.Close()
            exit 0
        }
    }
    Start-Sleep -Milliseconds 200
} while ($timer.Elapsed.TotalSeconds -lt 45)
throw 'No visible Git Khronos window with an enabled Open repository action'
