using System.Text.Json;

namespace Aviate.Analytics.Desktop;

internal sealed record DesktopConfiguration(Uri AppOrigin, Uri IdentityOrigin)
{
    public const string FileName = "analytics.desktop.json";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static string UserSettingsPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Aviate Analytics", "Desktop Settings", FileName);

    public static async Task<DesktopConfiguration> LoadAsync(string configFile)
    {
        var settings = JsonSerializer.Deserialize<Settings>(File.ReadAllText(configFile), Json)
            ?? throw new FormatException("Aviate Analytics could not read its connection settings.");
        var appOrigin = ReadOrigin(settings.AppOrigin, settings.AllowLoopbackHttp);
        if (settings.IdentityOrigin is not null)
        {
            return new DesktopConfiguration(
                appOrigin, ReadOrigin(settings.IdentityOrigin, settings.AllowLoopbackHttp));
        }
        return await DiscoverAsync(appOrigin, settings.AllowLoopbackHttp).ConfigureAwait(false);
    }

    public static async Task<DesktopConfiguration> ConnectAsync(string address)
    {
        address = address.Trim();
        if (!address.Contains("://", StringComparison.Ordinal))
        {
            address = "https://" + address;
        }
        return await DiscoverAsync(ReadOrigin(address, false), false).ConfigureAwait(false);
    }

    public void SaveUserSettings()
    {
        var path = UserSettingsPath;
        var directory = Path.GetDirectoryName(path)!;
        Directory.CreateDirectory(directory);
        var temporary = Path.Combine(directory, Path.GetRandomFileName());
        try
        {
            File.WriteAllText(temporary, JsonSerializer.Serialize(new
            {
                AppOrigin = AppOrigin.GetLeftPart(UriPartial.Authority),
            }, Json));
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    public bool AllowsNavigation(string address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var url) || url.UserInfo.Length != 0)
        {
            return false;
        }

        return SameOrigin(url, AppOrigin) || SameOrigin(url, IdentityOrigin);
    }

    private static async Task<DesktopConfiguration> DiscoverAsync(Uri appOrigin, bool allowLoopbackHttp)
    {
        using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
        {
            Timeout = TimeSpan.FromSeconds(8),
            MaxResponseContentBufferSize = 4096,
        };
        var url = new Uri(appOrigin, "/api/desktop-setup");
        var content = await client.GetStringAsync(url).ConfigureAwait(false);
        var settings = JsonSerializer.Deserialize<Settings>(content, Json)
            ?? throw new FormatException("The server did not provide Aviate Analytics connection settings.");
        if (!SameOrigin(appOrigin, ReadOrigin(settings.AppOrigin, allowLoopbackHttp)))
        {
            throw new FormatException("Use the Aviate Analytics address provided by your office.");
        }

        return new DesktopConfiguration(appOrigin, ReadOrigin(settings.IdentityOrigin, allowLoopbackHttp));
    }

    private static Uri ReadOrigin(string? address, bool allowLoopbackHttp)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var url) ||
            url.AbsolutePath != "/" || url.UserInfo.Length != 0 ||
            url.Query.Length != 0 || url.Fragment.Length != 0 ||
            (url.Scheme != Uri.UriSchemeHttps &&
                !(allowLoopbackHttp && url.Scheme == Uri.UriSchemeHttp && url.IsLoopback)))
        {
            throw new FormatException("Enter the Aviate Analytics HTTPS address provided by your office.");
        }
        return url;
    }

    private static bool SameOrigin(Uri first, Uri second) =>
        first.Scheme == second.Scheme &&
        first.IdnHost.Equals(second.IdnHost, StringComparison.OrdinalIgnoreCase) &&
        first.Port == second.Port;

    private sealed record Settings(string? AppOrigin, string? IdentityOrigin, bool AllowLoopbackHttp);
}
