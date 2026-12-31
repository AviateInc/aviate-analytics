using System.Text.Json;

namespace Aviate.Analytics.Desktop;

internal sealed class ConnectWindow : Form
{
    private readonly TextBox address = new()
    {
        Dock = DockStyle.Top,
        PlaceholderText = "analytics.example.internal",
        AccessibleName = "Office Analytics address",
    };
    private readonly Button connect = new() { Text = "Connect", AutoSize = true };
    private readonly Label feedback = new() { AutoSize = true, MaximumSize = new Size(480, 0) };

    public DesktopConfiguration? Configuration { get; private set; }

    public ConnectWindow()
    {
        Text = "Connect to Aviate Analytics";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AcceptButton = connect;

        var form = new TableLayoutPanel
        {
            AutoSize = true,
            Dock = DockStyle.Fill,
            Padding = new Padding(22),
            BackColor = Color.FromArgb(20, 43, 59),
            ForeColor = Color.White,
            ColumnCount = 1,
        };
        form.Controls.Add(new Label
        {
            Text = "Enter the Aviate Analytics address provided by your office.",
            AutoSize = true,
            Margin = new Padding(3, 3, 3, 10),
        });
        form.Controls.Add(address);
        form.Controls.Add(connect);
        form.Controls.Add(feedback);
        Controls.Add(form);

        connect.Click += async (_, _) => await ConnectAsync();
        address.TextChanged += (_, _) => connect.Enabled = address.Text.Trim().Length > 0;
        connect.Enabled = false;
        connect.ForeColor = SystemColors.ControlText;
    }

    private async Task ConnectAsync()
    {
        address.Enabled = false;
        connect.Enabled = false;
        feedback.Text = "Connecting…";
        try
        {
            var configuration = await DesktopConfiguration.ConnectAsync(address.Text);
            if (IsDisposed)
            {
                return;
            }
            configuration.SaveUserSettings();
            Configuration = configuration;
            DialogResult = DialogResult.OK;
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or
                                      JsonException or FormatException or IOException or UnauthorizedAccessException)
        {
            if (!IsDisposed)
            {
                feedback.Text = error switch
                {
                    FormatException => error.Message,
                    IOException or UnauthorizedAccessException => "Windows could not save the connection. Contact IT.",
                    _ => "Could not connect. Check the address and your office network, then try again.",
                };
            }
        }
        finally
        {
            if (!IsDisposed)
            {
                address.Enabled = true;
                connect.Enabled = true;
            }
        }
    }
}
