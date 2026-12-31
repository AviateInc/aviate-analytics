using System.Text.Json;

namespace Aviate.Analytics.Desktop;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();

        try
        {
            var configuration = LoadConfiguration(args);
            if (configuration is null)
            {
                using var setup = new ConnectWindow();
                if (setup.ShowDialog() != DialogResult.OK || setup.Configuration is null)
                {
                    return 0;
                }
                configuration = setup.Configuration;
            }

            Application.Run(new AnalyticsWindow(configuration));
            return 0;
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException)
        {
            return ShowError("Could not connect to Aviate Analytics. Check your office network and open the app again.");
        }
        catch (Exception error) when (error is JsonException or FormatException or IOException or
                                      UnauthorizedAccessException or ArgumentException)
        {
            return ShowError("Aviate Analytics could not read its connection settings. Contact IT for a fresh copy.");
        }
    }

    private static DesktopConfiguration? LoadConfiguration(string[] args)
    {
        var packaged = Path.Combine(AppContext.BaseDirectory, DesktopConfiguration.FileName);
        string? configFile = args.Length switch
        {
            0 when File.Exists(packaged) => packaged,
            0 when File.Exists(DesktopConfiguration.UserSettingsPath) => DesktopConfiguration.UserSettingsPath,
            0 => null,
            1 => Path.GetFullPath(args[0]),
            _ => throw new ArgumentException("Expected at most one configuration path."),
        };
        return configFile is null ? null : DesktopConfiguration.LoadAsync(configFile).GetAwaiter().GetResult();
    }

    private static int ShowError(string message)
    {
        MessageBox.Show(message, "Aviate Analytics", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }
}
