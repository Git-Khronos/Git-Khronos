# Windows PowerShell 5.1, disposable hosted runner only. The caller creates
# this checkout and independently compares the resulting Git index and HEAD.
param(
    [Parameter(Mandatory)][int]$ApplicationId,
    [Parameter(Mandatory)][string]$Repository,
    [Parameter(Mandatory)][string]$Baseline
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Expected a disposable hosted Windows runner'
}
$temp = (Get-Item -LiteralPath $env:RUNNER_TEMP).FullName.TrimEnd('\') + '\'
$repo = Get-Item -LiteralPath $Repository
if (!$repo.FullName.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase) -or
    !$repo.PSIsContainer -or ($repo.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    !(Test-Path -LiteralPath (Join-Path $repo.FullName '.git') -PathType Container)) {
    throw 'Expected an owned temporary checkout'
}
foreach ($file in 'selected file.txt', 'control.txt') {
    if (!(Test-Path -LiteralPath (Join-Path $repo.FullName $file) -PathType Leaf)) {
        throw "Missing fixture file: $file"
    }
}

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$owned = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ProcessIdProperty, $ApplicationId)
$buttons = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
$edits = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
$scope = [Windows.Automation.TreeScope]::Descendants
$dialogTitle = 'Open a Git repository'
$app = Get-Process -Id $ApplicationId

function Get-OwnedWindows([bool]$IncludeDialogs) {
    $roots = [Windows.Automation.AutomationElement]::RootElement.FindAll(
        [Windows.Automation.TreeScope]::Children, $owned)
    foreach ($root in $roots) {
        $root
        # A modal picker can be nested under its disabled owner in the UIA tree.
        if ($IncludeDialogs) {
            $dialogs = [Windows.Automation.PropertyCondition]::new(
                [Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
            foreach ($child in $root.FindAll($scope, $dialogs)) {
                if ($child.Current.ProcessId -eq $ApplicationId) { $child }
            }
        }
    }
}

function Wait-ForControl([string]$Phase) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $last = 'No visible owned window'
    do {
        if ($app.HasExited) { throw "Early application exit during $Phase" }
        try {
            $picking = $Phase -eq 'folder picker'
            $last = ''
            foreach ($window in Get-OwnedWindows $picking) {
                $info = $window.Current
                $last += " window=$($info.Name) class=$($info.ClassName) enabled=$($info.IsEnabled)"
                if (!$info.NativeWindowHandle -or $info.IsOffscreen -or !$info.IsEnabled) { continue }
                if ($picking) {
                    if ($info.Name -ne $dialogTitle -and $info.ClassName -ne '#32770') { continue }
                    $field = $null
                    foreach ($edit in $window.FindAll($scope, $edits)) {
                        $item = $edit.Current
                        $last += " edit=$($item.Name)/$($item.AutomationId)"
                        if ($item.IsOffscreen -or !$item.IsEnabled) { continue }
                        if ($item.Name -match '^Folder:?$' -or $item.AutomationId -in '1148', '1152') {
                            $field = $edit
                        }
                    }
                    foreach ($button in $window.FindAll($scope, $buttons)) {
                        $item = $button.Current
                        $last += " button=$($item.Name)/$($item.AutomationId)"
                        if ($field -and !$item.IsOffscreen -and $item.IsEnabled -and
                            ($item.Name -eq 'Select Folder' -or ($item.AutomationId -eq '1' -and $info.Name -eq $dialogTitle))) {
                            Write-Host "Found picker: $last"
                            return @{ Field = $field; Select = $button }
                        }
                    }
                    continue
                }
                if ($info.Name -notlike '*Git Khronos*') { continue }
                $commit = $false
                $selected = $null
                $control = $false
                $staged = $false
                foreach ($button in $window.FindAll($scope, $buttons)) {
                    $item = $button.Current
                    if ($item.IsOffscreen -or !$item.IsEnabled) { continue }
                    $label = $item.Name
                    if ($Phase -eq 'welcome' -and $label -like 'Open repository*') { return $button }
                    if ($label.StartsWith("$Baseline, by ", [StringComparison]::Ordinal)) { $commit = $true }
                    if ($label -ceq 'Stage selected file.txt') { $selected = $button }
                    if ($label -ceq 'Stage control.txt') { $control = $true }
                    if ($label -ceq 'Unstage selected file.txt') { $staged = $true }
                }
                $last += " baseline=$commit selected=$([bool]$selected) control=$control staged=$staged"
                if (!$commit -or !$control) { continue }
                if ($Phase -eq 'unstaged pair' -and $selected -and !$staged) { return $selected }
                if ($Phase -eq 'staged selection' -and $staged -and !$selected) { return $window }
            }
        } catch [Windows.Automation.ElementNotAvailableException] {
            # A navigation or refresh replaced the tree. Re-read, never repeat a click.
        }
        Start-Sleep -Milliseconds 250
    } while ($timer.Elapsed.TotalSeconds -lt 45)
    throw "Timeout waiting for $Phase. $($last.Substring(0, [Math]::Min(1800, $last.Length)))"
}

function Invoke-Button($Button) {
    $Button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}

try {
    Invoke-Button (Wait-ForControl 'welcome')
    $picker = Wait-ForControl 'folder picker'
    $value = $picker.Field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
    $value.SetValue($repo.FullName)
    if ($value.Current.Value -cne $repo.FullName) { throw 'Folder picker path mismatch' }
    Invoke-Button $picker.Select
    $stage = Wait-ForControl 'unstaged pair'
    Write-Output "Visible baseline '$Baseline' and both unstaged files; invoking Stage selected file.txt"
    Invoke-Button $stage
    $null = Wait-ForControl 'staged selection'
    Write-Output 'Visible Unstage selected file.txt and Stage control.txt'
} finally {
    try {
        foreach ($target in @($dialogTitle, '*Git Khronos*')) {
            if ($app.HasExited) { break }
            foreach ($window in Get-OwnedWindows ($target -eq $dialogTitle)) {
                $info = $window.Current
                if ($info.ProcessId -eq $ApplicationId -and !$info.IsOffscreen -and
                    $info.IsEnabled -and $info.Name -like $target) {
                    $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
                    break
                }
            }
        }
    } finally { $app.Dispose() }
}
