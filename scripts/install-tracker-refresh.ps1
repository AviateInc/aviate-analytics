$ErrorActionPreference = 'Stop'

$taskName = 'Aviate Analytics Tracker Refresh'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$script = Join-Path $PSScriptRoot 'refresh-tracker.ps1'
$repo = Split-Path -Parent $PSScriptRoot
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

$action = New-ScheduledTaskAction -Execute $shell -Argument ('-NoProfile -NonInteractive -File "' + $script + '" -Scheduled') -WorkingDirectory $repo
$start = [datetime]::Today.AddHours(3).AddMinutes(20)
$daily = New-ScheduledTaskTrigger -Daily -At $start
$daily.Repetition = (New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Hours 20 -Minutes 40)).Repetition
$logon = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 25) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($daily, $logon) -Principal $principal -Settings $settings -Description 'Refresh Aviate Analytics from Tracker using the signed-in Windows account. Retry through the day when Docker or PostgreSQL is unavailable.' -Force
