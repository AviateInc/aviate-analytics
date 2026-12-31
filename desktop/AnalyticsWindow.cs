using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Aviate.Analytics.Desktop;

internal sealed class AnalyticsWindow : Form
{
    private readonly DesktopConfiguration configuration;
    private readonly System.Windows.Forms.Timer releaseTimer = new() { Interval = 60_000 };
    private readonly HttpClient releases = new(new HttpClientHandler { AllowAutoRedirect = false })
    {
        Timeout = TimeSpan.FromSeconds(5),
        MaxResponseContentBufferSize = 4096,
    };
    private readonly ToolStrip updateBar = new()
    {
        Dock = DockStyle.Top,
        GripStyle = ToolStripGripStyle.Hidden,
        BackColor = Color.FromArgb(246, 229, 166),
        Visible = false,
    };
    private string? loadedRelease;
    private string? availableRelease;
    private bool checkingRelease;
    private readonly WebView2 browser = new() { Dock = DockStyle.Fill, AllowExternalDrop = false };
    private readonly TableLayoutPanel status = new()
    {
        Dock = DockStyle.Fill,
        BackColor = Color.FromArgb(16, 31, 44),
        ColumnCount = 1,
        RowCount = 4,
        Padding = new Padding(24),
    };
    private readonly Label message = new()
    {
        Anchor = AnchorStyles.None,
        AutoSize = true,
        MaximumSize = new Size(700, 0),
        TextAlign = ContentAlignment.MiddleCenter,
        ForeColor = Color.White,
        Padding = new Padding(0, 0, 0, 14),
    };
    private readonly Button retry = new()
    {
        Anchor = AnchorStyles.None,
        AutoSize = true,
        Text = "Try again",
        Visible = false,
    };

    public AnalyticsWindow(DesktopConfiguration configuration)
    {
        this.configuration = configuration;
        Text = "Aviate Analytics";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1200, 790);
        MinimumSize = new Size(640, 480);
        StartPosition = FormStartPosition.CenterScreen;

        status.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        status.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        status.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        status.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        status.Controls.Add(message, 0, 1);
        status.Controls.Add(retry, 0, 2);
        Controls.Add(browser);
        Controls.Add(status);
        Controls.Add(updateBar);
        updateBar.Items.Add(new ToolStripLabel("Aviate Analytics update available"));
        updateBar.Items.Add(new ToolStripButton("Reload Analytics", null, (_, _) =>
        {
            loadedRelease = availableRelease;
            updateBar.Hide();
            browser.CoreWebView2?.Navigate(configuration.AppOrigin.AbsoluteUri);
        }));
        releaseTimer.Tick += async (_, _) => await CheckReleaseAsync();
        ShowStatus("Opening Aviate Analytics…");

        Shown += async (_, _) =>
        {
            await OpenAsync();
            if (!IsDisposed)
            {
                releaseTimer.Start();
                await CheckReleaseAsync();
            }
        };
        retry.Click += async (_, _) => await OpenAsync();
    }

    private async Task OpenAsync()
    {
        ShowStatus("Connecting to Aviate Analytics…");
        try
        {
            if (browser.CoreWebView2 == null)
            {
                var profile = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Aviate Analytics", "Desktop Browser");
                var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
                if (IsDisposed)
                {
                    return;
                }
                await browser.EnsureCoreWebView2Async(environment);
                if (IsDisposed)
                {
                    return;
                }
                var core = browser.CoreWebView2
                    ?? throw new InvalidOperationException("WebView2 initialization returned no browser.");
                ConfigureBrowser(core);
            }

            browser.CoreWebView2?.Navigate(configuration.AppOrigin.AbsoluteUri);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            ShowStatus("Microsoft Edge WebView2 Runtime is required. Ask IT to install it, then try again.", true);
        }
        catch (Exception error) when (error is InvalidOperationException or System.Runtime.InteropServices.COMException or IOException or UnauthorizedAccessException)
        {
            ShowStatus("Windows could not open the Analytics browser. Try again or contact IT.", true);
        }
    }

    private async Task CheckReleaseAsync()
    {
        if (checkingRelease || IsDisposed)
        {
            return;
        }

        checkingRelease = true;
        try
        {
            var versionUrl = new Uri(configuration.AppOrigin, "/api/desktop-release");
            var version = (await releases.GetStringAsync(versionUrl)).Trim();
            if (IsDisposed || version.Length == 0)
            {
                return;
            }

            loadedRelease ??= version;
            availableRelease = version;
            updateBar.Visible = version != loadedRelease;
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or ObjectDisposedException)
        {
            // Keep the open dashboard available during deployment or network interruptions.
        }
        finally
        {
            checkingRelease = false;
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            releaseTimer.Dispose();
            releases.Dispose();
        }
        base.Dispose(disposing);
    }

    private void ConfigureBrowser(CoreWebView2 core)
    {
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
        core.LaunchingExternalUriScheme += (_, args) => args.Cancel = true;
        core.NavigationStarting += (_, args) => args.Cancel = !configuration.AllowsNavigation(args.Uri);
        core.FrameNavigationStarting += (_, args) =>
            args.Cancel = args.Uri != "about:blank" && !configuration.AllowsNavigation(args.Uri);
        core.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            if (args.IsUserInitiated && configuration.AllowsNavigation(args.Uri))
            {
                core.Navigate(args.Uri);
            }
        };
        core.NavigationCompleted += (_, args) =>
        {
            if (args.IsSuccess || args.HttpStatusCode >= 400)
            {
                status.Hide();
            }
            else if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
            {
                ShowStatus("Could not reach Aviate Analytics. Check your office network connection and try again.", true);
            }
        };
    }

    private void ShowStatus(string text, bool canRetry = false)
    {
        if (IsDisposed)
        {
            return;
        }

        message.Text = text;
        retry.Visible = canRetry;
        status.Show();
        status.BringToFront();
    }
}
