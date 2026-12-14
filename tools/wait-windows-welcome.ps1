# Windows PowerShell includes the desktop UI Automation assemblies. Search only
# the application window, not any other web browser or desktop on this host.
param([int]$ApplicationId, [long]$WindowHandle)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$WindowHandle)
if ($root.Current.ProcessId -ne $ApplicationId) { throw 'Unexpected window owner' }
Write-Output "Window class: $($root.Current.ClassName); title: $($root.Current.Name)"
$button = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
$timer = [Diagnostics.Stopwatch]::StartNew()
do {
    $controls = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $button)
    foreach ($control in $controls) {
        if ($control.Current.Name -like 'Open repository*' -and !$control.Current.IsOffscreen -and $control.Current.IsEnabled) {
            Write-Output "Open repository button visible and enabled at $($timer.ElapsedMilliseconds) ms"
            exit 0
        }
    }
    Start-Sleep -Milliseconds 200
} while ($timer.Elapsed.TotalSeconds -lt 45)
throw "Welcome action unavailable ($($controls.Count) buttons)"
