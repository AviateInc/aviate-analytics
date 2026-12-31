# Aviate Analytics for Windows

The desktop app connects to the shared Aviate Analytics server over the office network. Your Keycloak account and Microsoft Authenticator work the same way as they do in the browser.

1. Extract the office package.
2. Open `Aviate Analytics.exe` and sign in with your Aviate account.

The office package connects to the shared server automatically. If you see a **Connect to Aviate Analytics** screen, enter the office address provided by IT once. The desktop client remembers it for your Windows account.

The workstation needs the Microsoft Edge WebView2 Runtime, trust for your company HTTPS certificate authority, and network access to both servers. IT can [install WebView2 offline](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution#offline-deployment) if needed. Normal use requires access to the internal server. The runtime and app packages can be distributed through an internal share.

## Build

With the .NET 10 SDK, publish the Windows client with its .NET runtime.

```text
dotnet publish desktop/Aviate.Analytics.Desktop.csproj -c Release -r win-x64 --self-contained true -p:DebugType=None
```

To prepare the office package, run `python desktop/package_windows.py <publish-folder> Aviate-Analytics-win-x64.zip --app-origin https://analytics.example.internal`. Replace the example with the actual server origin. With no origin supplied, the ZIP opens the first-run setup screen. Use `win-arm64` for ARM64 Windows devices. Install the matching WebView2 Runtime. The app executable also accepts an absolute path to a central configuration file as its single argument.

For a laptop pilot, name the archive `Aviate-Analytics-Laptop-Pilot-win-x64.zip` and package it with `--app-origin http://127.0.0.1:3000 --allow-loopback-http`. This copy runs on the laptop hosting Docker. The app validates HTTPS certificates using Windows trust.


## Feature updates from GitHub

Push the feature to `main`. The [Publish Aviate Analytics workflow](../.github/workflows/publish-analytics.yaml) builds and tests the server image, prepares a Windows client package, and deploys the server when the on-premises runner is configured. Running clients check once a minute for a new server build and offer **Reload Analytics** so users can finish their current work first. Opening the app loads the current server release. These updates use the internal Analytics endpoint.

For the first rollout, set the GitHub repository variable `AVIATE_DESKTOP_APP_ORIGIN` to the actual internal Analytics HTTPS URL. The workflow publishes the `analytics-windows` office ZIP once that address is set. Distribute it on the internal share. The workflow publishes a new ZIP when the Windows launcher changes. Automatic Windows launcher installation can be managed separately through IT's signed MSIX/App Installer or software distribution system. Dashboard feature releases are delivered by the shared server.
