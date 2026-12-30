param(
    [string]$AgentConfig,
    [string]$RunAs
)

$ErrorActionPreference = 'Stop'

$taskName = 'Aviate Analytics Tracker Refresh'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$script = Join-Path $PSScriptRoot 'refresh-tracker.ps1'
$repo = Split-Path -Parent $PSScriptRoot
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

if ($AgentConfig -or $RunAs) {
    if (-not $AgentConfig -or -not $RunAs) {
        throw 'Supply both -AgentConfig and -RunAs for the unattended Tracker agent.'
    }
    $config = (Resolve-Path -LiteralPath $AgentConfig).ProviderPath
    $arguments = '-NoProfile -NonInteractive -File "' + $script + '" -AgentConfig "' + $config + '"'
    $action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $repo
    $poll = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 105)
    $credential = Get-Credential -UserName $RunAs -Message 'Windows service account for the Aviate Analytics Tracker task'
    if (-not $credential) {
        throw 'Tracker task registration cancelled.'
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $poll -Settings $settings -User $credential.UserName -Password $credential.GetNetworkCredential().Password -RunLevel Limited -Description 'Process Analytics Tracker imports with no interactive sign-in.' -Force
    return
}

$action = New-ScheduledTaskAction -Execute $shell -Argument ('-NoProfile -NonInteractive -File "' + $script + '" -Scheduled') -WorkingDirectory $repo
$start = [datetime]::Today.AddHours(3).AddMinutes(20)
$daily = New-ScheduledTaskTrigger -Daily -At $start
$daily.Repetition = (New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Hours 20 -Minutes 40)).Repetition
$logon = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 25) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($daily, $logon) -Principal $principal -Settings $settings -Description 'Refresh Aviate Analytics from Tracker using the signed-in Windows account. Retry through the day when Docker or PostgreSQL is unavailable.' -Force
