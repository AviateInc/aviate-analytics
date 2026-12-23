param(
    [string]$TrackerPath = (Join-Path $env:APPDATA 'Tracker/TrackerV3c.accdb')
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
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
                $value = $records.Fields.Item($index).Value
                $row[$Keys[$index]] = if ($value -is [datetime]) {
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

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $engine = New-Object -ComObject DAO.DBEngine.120
    $database = $engine.OpenDatabase($TrackerPath, $false, $true)
    try {
        $quotes = @(foreach ($channel in $channels) {
            $sql = 'SELECT [tid], [QUOTENUM], [qStatus], [Status], [SSaught], [Received] FROM [' + $channel.Quotes + ']'
            Read-TrackerTable $database $sql $channel.Name @('id', 'number', 'status', 'color', 'sourcesSought', 'received')
        })
        $orders = @(foreach ($channel in $channels) {
            $sql = 'SELECT [ID], [QUOTENUM], [OrderNum], [InvNum], [fState], [' + $channel.OrderStatus + '], [DatePORec], [cancel_date] FROM [' + $channel.Orders + ']'
            Read-TrackerTable $database $sql $channel.Name @('id', 'quoteNumber', 'number', 'invoice', 'workflow', 'status', 'received', 'cancelled')
        })
    } finally {
        $database.Close()
    }

    $snapshot = ConvertTo-Json -InputObject @{ quotes = $quotes; orders = $orders } -Depth 4 -Compress
    $snapshot | docker compose exec -T api node --import tsx server/tracker-import.ts
    if ($LASTEXITCODE -ne 0) {
        throw 'Tracker staging failed. The previous successful snapshot is still available.'
    }
} finally {
    Pop-Location
}
