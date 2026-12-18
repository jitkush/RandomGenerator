param(
    [Parameter(Mandatory)]
    [ValidateSet('Approval', 'Blocker', 'Quota', 'Completed')]
    [string]$Event,
    [string]$Detail = '',
    [ValidateRange(1, 60)]
    [int]$Seconds = 8
)

$ErrorActionPreference = 'Stop'
$labels = @{
    Approval = 'Human approval required'
    Blocker = 'Unresolved blocker'
    Quota = 'Quota exhausted'
    Completed = 'Approved phase completed'
}
$icon = if ($Event -eq 'Completed') { 64 } else { 48 }
$shell = New-Object -ComObject WScript.Shell
$result = $shell.Popup($Detail, $Seconds, "Inventory Optimizer - $($labels[$Event])", $icon)
if ($result -notin 1, -1) { throw "Unexpected popup result $result" }
$labels[$Event]
