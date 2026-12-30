using System.Globalization;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace Aviate.Tracker;

[SupportedOSPlatform("windows")]
internal static class TrackerSource
{
    private const int Snapshot = 4;
    private const int ReadOnly = 4;
    private static readonly Channel[] Channels =
    [
        new("standard", "dbo_tbl_Quotes", "dbo_tbl_Orders", "OrderStatus"),
        new("grainger", "dbo_tbl_Grainger", "dbo_tbl_Grainger_Orders", "OrderStatus"),
        new("gsa", "dbo_tbl_GSA", "dbo_tbl_GSA_Orders", "Order_Status"),
        new("roofing", "dbo_tbl_roofing", "dbo_tbl_roofing_orders", "OrderStatus"),
    ];

    public static TrackerSnapshot Read(string path)
    {
        var daoType = Type.GetTypeFromProgID("DAO.DBEngine.120", throwOnError: true)
            ?? throw new InvalidOperationException("Install Access Database Engine for the collector architecture.");
        dynamic engine = Activator.CreateInstance(daoType)
            ?? throw new InvalidOperationException("Could not start the Access Database Engine.");
        try
        {
            dynamic database = engine.OpenDatabase(path, false, true);
            try
            {
                var quotes = new List<Quote>();
                var orders = new List<Purchase>();
                foreach (Channel channel in Channels)
                {
                    ReadRows((object)database,
                        $"SELECT [tid], [QUOTENUM], [qStatus], [Status], [SSaught], [Received] FROM [{channel.Quotes}]",
                        6, (object?[] fields) => quotes.Add(new Quote(channel.Name,
                            AsText(fields[0]), AsText(fields[1]), AsText(fields[2]), AsText(fields[3]),
                            AsText(fields[4]), AsText(fields[5]))));
                    ReadRows((object)database,
                        $"SELECT [ID], [QUOTENUM], [OrderNum], [InvNum], [fState], [{channel.Status}], [DatePORec], [cancel_date], [SubTotal] FROM [{channel.Orders}]",
                        9, (object?[] fields) => orders.Add(new Purchase(channel.Name,
                            AsText(fields[0]), AsText(fields[1]), AsText(fields[2]), AsText(fields[3]),
                            AsText(fields[4]), AsText(fields[5]), AsText(fields[6]), AsText(fields[7]),
                            AsCents(fields[8]))));
                }
                return new TrackerSnapshot(quotes, orders);
            }
            finally
            {
                Close(database);
            }
        }
        finally
        {
            Marshal.ReleaseComObject(engine);
        }
    }

    private static void ReadRows(dynamic database, string sql, int columns, Action<object?[]> consume)
    {
        dynamic records = database.OpenRecordset(sql, Snapshot, ReadOnly);
        try
        {
            dynamic fields = records.Fields;
            var bindings = new object?[columns];
            try
            {
                for (int i = 0; i < columns; i++)
                {
                    bindings[i] = fields.Item(i);
                }
                var values = new object?[columns];
                while (!records.EOF)
                {
                    for (int i = 0; i < columns; i++)
                    {
                        dynamic field = bindings[i]!;
                        values[i] = field.Value;
                    }
                    consume(values);
                    records.MoveNext();
                }
            }
            finally
            {
                foreach (object? binding in bindings)
                {
                    if (binding != null)
                    {
                        Marshal.ReleaseComObject(binding);
                    }
                }
                Marshal.ReleaseComObject(fields);
            }
        }
        finally
        {
            Close(records);
        }
    }

    private static void Close(dynamic resource)
    {
        try
        {
            resource.Close();
        }
        finally
        {
            Marshal.ReleaseComObject(resource);
        }
    }

    private static string AsText(object? value) => value switch
    {
        null or DBNull => "",
        DateTime date => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture) ?? "",
    };

    private static long? AsCents(object? value)
    {
        if (value is null or DBNull)
        {
            return null;
        }
        var cents = decimal.Round(Convert.ToDecimal(value, CultureInfo.InvariantCulture) * 100,
            0, MidpointRounding.AwayFromZero);
        return Math.Abs(cents) <= 9_007_199_254_740_991m ? (long)cents : null;
    }

    private sealed record Channel(string Name, string Quotes, string Orders, string Status);
}

internal sealed record TrackerSnapshot(List<Quote> Quotes, List<Purchase> Orders);

internal sealed record Quote(string Channel, string Id, string Number, string Status,
    string Color, string SourcesSought, string Received);

internal sealed record Purchase(string Channel, string Id, string QuoteNumber, string Number,
    string Invoice, string Workflow, string Status, string Received, string Cancelled, long? SubtotalCents);
