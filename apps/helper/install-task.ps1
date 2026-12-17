# Registers the desktop OCR helper's nightly task (ARCHITECTURE.md §5d).
#
# Daily at -At (default 02:05), waking the PC if it is asleep, only while you are signed in -- the
# helper needs your mapped network access to the library, and runs hidden. Run again to change
# the time; -Remove takes it away.
param([string]$At = "02:05", [switch]$Remove)

$ErrorActionPreference = "Stop"
$name = "private-stock desktop OCR helper"

if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    "Removed '$name'."
    return
}

$run = Join-Path $PSScriptRoot "run.ps1"
# PowerShell 7 where it is installed: Windows PowerShell is optional on Windows 11 and may be absent,
# and a task naming a missing program fails every night with 0x80070002 and writes no log at all.
$shell = (Get-Command pwsh.exe, powershell.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $shell) { throw "Neither pwsh.exe nor powershell.exe is on the PATH." }
$action = New-ScheduledTaskAction -Execute $shell `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$run`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable:$false `
    -ExecutionTimeLimit (New-TimeSpan -Hours 6) -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
    -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Force | Out-Null
"Registered '$name' daily at $At."
