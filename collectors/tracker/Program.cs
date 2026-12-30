using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text.Json;

namespace Aviate.Tracker;

[SupportedOSPlatform("windows")]
internal static class Program
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan UploadTimeout = TimeSpan.FromMinutes(5);

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 1 && !(args.Length == 2 && args[0] == "--check-source"))
        {
            Console.Error.WriteLine("Usage: Aviate.Tracker.Collector <config.json> or --check-source <Tracker.accdb>");
            return 2;
        }

        string phase = "reading the collector configuration";
        try
        {
            if (args.Length == 2)
            {
                phase = "reading the Tracker source";
                var check = TrackerSource.Read(args[1]);
                Console.WriteLine($"Tracker source available. {check.Quotes.Count} quotes and {check.Orders.Count} orders.");
                return 0;
            }

            var config = CollectorConfig.Read(args[0], Json);
            var endpoint = new Uri(config.CollectionOrigin, "/api/collection/v1/tracker");
            using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
            {
                Timeout = Timeout.InfiniteTimeSpan,
            };
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", config.Token);

            phase = "claiming work";
            using var claim = Send(client, endpoint, HttpMethod.Post, RequestTimeout);
            claim.EnsureSuccessStatusCode();
            var claimBody = JsonSerializer.Deserialize<Claim>(claim.Content.ReadAsStream(), Json)
                ?? throw new JsonException("Missing claim response.");
            if (claimBody.RunId == null)
            {
                return 0;
            }

            Guid runId = claimBody.RunId.Value;
            try
            {
                phase = "reading the Tracker source";
                var snapshot = TrackerSource.Read(config.TrackerPath);
                phase = "uploading the snapshot";
                using var upload = Send(client, endpoint, HttpMethod.Put, UploadTimeout, runId,
                    JsonSerializer.SerializeToUtf8Bytes(snapshot, Json));
                upload.EnsureSuccessStatusCode();
                Log($"Imported {snapshot.Quotes.Count} Tracker quotes and {snapshot.Orders.Count} orders.");
            }
            catch
            {
                try
                {
                    using var failed = Send(client, endpoint, HttpMethod.Delete, RequestTimeout, runId);
                    failed.EnsureSuccessStatusCode();
                }
                catch (Exception)
                {
                    Log("Could not notify the Collection API that the Tracker job failed.");
                }
                throw;
            }

            return 0;
        }
        catch (Exception error)
        {
            string detail = error switch
            {
                HttpRequestException { StatusCode: { } status } => $" HTTP {(int)status}.",
                COMException com => $" Access error 0x{com.ErrorCode:X8}.",
                _ => $" {error.GetType().Name}.",
            };
            Log($"Tracker collection failed while {phase}.{detail}");
            return 1;
        }
    }

    private static HttpResponseMessage Send(
        HttpClient client, Uri endpoint, HttpMethod method, TimeSpan timeout,
        Guid? runId = null, byte[]? body = null)
    {
        using var deadline = new CancellationTokenSource(timeout);
        using var request = new HttpRequestMessage(method, endpoint);
        if (runId.HasValue)
        {
            request.Headers.Add("X-Import-Id", runId.Value.ToString());
        }
        if (body != null)
        {
            request.Content = new ByteArrayContent(body);
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        }
        return client.Send(request, deadline.Token);
    }

    private static void Log(string message)
    {
        Console.WriteLine(message);
        var directory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Aviate Analytics");
        try
        {
            Directory.CreateDirectory(directory);
            File.AppendAllText(Path.Combine(directory, "tracker-collector.log"),
                $"[{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss zzz}] {message}{Environment.NewLine}");
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine("Could not write the Tracker collector log.");
        }
    }

    private sealed record Claim(Guid? RunId);

    private sealed record CollectorConfig(Uri CollectionOrigin, string TrackerPath, string Token)
    {
        public static CollectorConfig Read(string file, JsonSerializerOptions json)
        {
            using var stream = File.OpenRead(file);
            var config = JsonSerializer.Deserialize<CollectorConfig>(stream, json)
                ?? throw new JsonException("Missing collector configuration.");
            var origin = config.CollectionOrigin;
            if (origin is null || !origin.IsAbsoluteUri || origin.AbsolutePath != "/" ||
                !string.IsNullOrEmpty(origin.Query) || !string.IsNullOrEmpty(origin.Fragment) ||
                !string.IsNullOrEmpty(origin.UserInfo) ||
                (origin.Scheme != "https" && (origin.Scheme != "http" || !origin.IsLoopback)) ||
                string.IsNullOrWhiteSpace(config.Token) || config.Token.Length < 32 ||
                string.IsNullOrWhiteSpace(config.TrackerPath) || !Path.IsPathFullyQualified(config.TrackerPath))
            {
                throw new FormatException("Use an HTTPS origin, a full Tracker path and a collector token.");
            }
            return config;
        }
    }
}
