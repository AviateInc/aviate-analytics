param(
    [string]$TrackerPath = (Join-Path $env:APPDATA 'Tracker/TrackerV3c.accdb'),
    [switch]$Scheduled,
    [string]$AgentConfig
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$logDirectory = Join-Path $env:LOCALAPPDATA 'Aviate Analytics'

if ($Scheduled -and -not $AgentConfig) {
    $pacific = [TimeZoneInfo]::FindSystemTimeZoneById('Pacific Standard Time')
    $now = [TimeZoneInfo]::ConvertTime([DateTimeOffset]::UtcNow, $pacific)
    if ($now.TimeOfDay -lt (New-TimeSpan -Hours 3 -Minutes 20)) {
        return
    }
}

function Write-TrackerLog([string]$Message) {
    New-Item -Path $logDirectory -ItemType Directory -Force | Out-Null
    Add-Content -LiteralPath (Join-Path $logDirectory 'tracker-refresh.log') -Encoding UTF8 -Value ("[{0:yyyy-MM-dd HH:mm:ss zzz}] {1}" -f [DateTimeOffset]::Now, $Message)
}

function Read-PostgresValue([string]$Sql) {
    $value = docker compose exec -T postgres psql -X -U analytics -d analytics -At -v ON_ERROR_STOP=1 -c $Sql
    if ($LASTEXITCODE -ne 0) {
        throw 'PostgreSQL could not be reached.'
    }
    return ($value -join '').Trim()
}

$channels = @(
    @{ Name = 'standard'; Quotes = 'dbo_tbl_Quotes'; Orders = 'dbo_tbl_Orders'; OrderStatus = 'OrderStatus' },
    @{ Name = 'grainger'; Quotes = 'dbo_tbl_Grainger'; Orders = 'dbo_tbl_Grainger_Orders'; OrderStatus = 'OrderStatus' },
    @{ Name = 'gsa'; Quotes = 'dbo_tbl_GSA'; Orders = 'dbo_tbl_GSA_Orders'; OrderStatus = 'Order_Status' },
    @{ Name = 'roofing'; Quotes = 'dbo_tbl_roofing'; Orders = 'dbo_tbl_roofing_orders'; OrderStatus = 'OrderStatus' }
)

function Read-TrackerTable($Database, [string]$Sql, [string]$Channel, [string[]]$Keys) {
    # DAO snapshot recordset and read-only options.
    $records = $Database.OpenRecordset($Sql, 4, 4)
    try {
        while (-not $records.EOF) {
            $row = @{ channel = $Channel }
            for ($index = 0; $index -lt $Keys.Length; $index++) {
                $key = $Keys[$index]
                $value = $records.Fields.Item($index).Value
                if ($key -eq 'subtotalCents') {
                    $row[$key] = $null
                    if ($null -ne $value -and $value -isnot [DBNull]) {
                        $cents = [decimal]::Round(([decimal]$value * 100), 0, [MidpointRounding]::AwayFromZero)
                        if ([Math]::Abs($cents) -le 9007199254740991) {
                            $row[$key] = [long]$cents
                        }
                    }
                    continue
                }

                $row[$key] = if ($value -is [datetime]) {
                    $value.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
                } else {
                    [string]$value
                }
            }
            $row
            $records.MoveNext()
        }
    } finally {
        $records.Close()
    }
}

$mutex = [System.Threading.Mutex]::new($false, 'Local\AviateAnalyticsTrackerRefresh')
try {
    try {
        $acquired = $mutex.WaitOne(0)
    } catch [System.Threading.AbandonedMutexException] {
        $acquired = $true
    }

    if (-not $acquired) {
        Write-Output 'Another Tracker refresh is already running.'
        return
    }

    $runId = $null
    Push-Location (Join-Path $PSScriptRoot '..')
    try {
        if ($AgentConfig) {
            $phase = 'claiming work from Analytics'
            $settings = Get-Content -LiteralPath $AgentConfig -Raw | ConvertFrom-Json
            $origin = [uri]$settings.AnalyticsOrigin
            if ($origin.Scheme -ne 'https' -or $origin.UserInfo -or $origin.Query -or $origin.Fragment -or $origin.AbsolutePath -ne '/') {
                throw 'The Tracker agent requires an HTTPS Analytics origin.'
            }
            if ($settings.Token.Length -lt 32) {
                throw 'Invalid Tracker agent token.'
            }
            $TrackerPath = $settings.TrackerPath
            $endpoint = [uri]::new($origin, '/api/imports/tracker')
            $headers = @{ Authorization = "Bearer $($settings.Token)" }
            $claim = Invoke-RestMethod -Uri $endpoint -Method Post -Headers $headers -TimeoutSec 30 -MaximumRedirection 0
            $runId = $claim.runId
            if (-not $runId) {
                return
            }
            $headers['x-import-id'] = $runId
        } else {
            $phase = 'checking Docker and PostgreSQL'
            $snapshotTable = Read-PostgresValue "SELECT to_regclass('tracker.snapshot');"
            if ($Scheduled -and $snapshotTable) {
                $doneToday = Read-PostgresValue "SELECT (imported_at AT TIME ZONE 'America/Los_Angeles')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Los_Angeles')::date FROM tracker.snapshot WHERE singleton;"
                if ($doneToday -eq 't') {
                    Write-Output 'Tracker has already been refreshed today.'
                    return
                }
            }
        }

        $phase = 'reading the Tracker tables'
        $engine = New-Object -ComObject DAO.DBEngine.120
        $database = $engine.OpenDatabase($TrackerPath, $false, $true)
        try {
            $quotes = @(foreach ($channel in $channels) {
                $sql = 'SELECT [tid], [QUOTENUM], [qStatus], [Status], [SSaught], [Received] FROM [' + $channel.Quotes + ']'
                Read-TrackerTable $database $sql $channel.Name @('id', 'number', 'status', 'color', 'sourcesSought', 'received')
            })
            $orders = @(foreach ($channel in $channels) {
                $sql = 'SELECT [ID], [QUOTENUM], [OrderNum], [InvNum], [fState], [' + $channel.OrderStatus + '], [DatePORec], [cancel_date], [SubTotal] FROM [' + $channel.Orders + ']'
                Read-TrackerTable $database $sql $channel.Name @('id', 'quoteNumber', 'number', 'invoice', 'workflow', 'status', 'received', 'cancelled', 'subtotalCents')
            })
        } finally {
            $database.Close()
        }

        $phase = 'staging the Tracker snapshot'
        $snapshot = ConvertTo-Json -InputObject @{ quotes = $quotes; orders = $orders } -Depth 4 -Compress
        if ($AgentConfig) {
            $payload = [System.Text.Encoding]::UTF8.GetBytes($snapshot)
            Invoke-RestMethod -Uri $endpoint -Method Put -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $payload -TimeoutSec 300 -MaximumRedirection 0 | Out-Null
        } else {
            $snapshot | docker compose run --rm --no-deps -T tracker-import
            if ($LASTEXITCODE -ne 0) {
                throw 'Tracker staging failed.'
            }
        }
    } catch {
        if ($runId) {
            try {
                Invoke-RestMethod -Uri $endpoint -Method Delete -Headers $headers -TimeoutSec 15 -MaximumRedirection 0 | Out-Null
            } catch {
                Write-TrackerLog 'Could not report the failed Tracker job to Analytics.'
            }
        }
        $message = "Tracker refresh failed while $phase. The last successful snapshot is still available if one exists."
        Write-TrackerLog $message
        throw $message
    } finally {
        Pop-Location
    }

    Write-TrackerLog "Tracker refresh completed with $($quotes.Count) quotes and $($orders.Count) orders."
} finally {
    if ($acquired) {
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
