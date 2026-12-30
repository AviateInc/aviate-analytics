# On-premises Aviate Analytics

Run the Compose stack on an always-on Linux Docker host or VM. On TrueNAS, use a Linux VM with a separate LAN address so Nginx can use port 443 without sharing the NAS administration address. Nginx serves the two HTTPS names and forwards Analytics requests to Next.js and identity requests to Keycloak. Run the Tracker agent on an always-on Windows machine with the compatible Access DAO runtime, a working Tracker front end, and access to the linked tables under its task account. The Windows agent only needs HTTPS to Analytics and access to Tracker. QuoteWerks connects directly from Docker to the internal SQL Server using the existing read-only SQL login and validated TLS.

## Install the server

1. Point two internal DNS names at the host's LAN IP. Obtain a certificate valid for both names from the company CA. Put the PEM certificate chain in `server.pem`, its private key in `server-key.pem`, and the trusted CA chain in `ca.pem` in a protected directory outside this repository. Domain clients and the Tracker host must trust the CA.
2. Create the server's ignored `.env` from `.env.example`. Set the variables below. Generate separate random values of at least 32 characters for `POSTGRES_PASSWORD`, `API_TOKEN`, `AUTH_SECRET`, `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_ADMIN_PASSWORD`, `KEYCLOAK_POSTGRES_PASSWORD`, and `TRACKER_AGENT_TOKEN`. Keep the environment files readable only by deployment operators. Configure QuoteWerks in the ignored `.env.local` using the read-only SQL settings and IT's certificate details.
3. Build the application image and pull the dependency images on a connected build machine or through the internal registry. For a disconnected host, transfer `aviate-analytics:local`, `postgres:17-alpine`, `redis:7-alpine`, `quay.io/keycloak/keycloak:26.8.2`, and `nginx:stable-alpine` with `docker save` and `docker load`, using images for the server's architecture. Transfer the Compose files, proxy configuration, realm and themes. Start the stack from that directory with the command below.
4. Allow TCP 443 to the LAN interface from internal clients only. Keep the API, PostgreSQL, Redis, and Keycloak management port private. Confirm both HTTPS names from an office device and verify Analytics sign-in, TOTP enrollment, and sign-out. The clock on the servers and authenticator must stay in sync. Microsoft Authenticator generates Keycloak TOTP codes locally.
5. Back up both named PostgreSQL volumes using consistent database backups. If moving the laptop's existing identity database, update the Analytics client's valid callback URL and web origin in Keycloak to the server HTTPS origin. Existing realm imports are skipped when the realm exists. The Analytics user directory keys users by issuer, so a changed issuer requires signing in again and creates a directory record under the new issuer. Historical reports remain in the Analytics database.

```dotenv
DATA_MODE=quotewerks
APP_ORIGIN=https://analytics.example.internal
KEYCLOAK_ORIGIN=https://analytics-id.example.internal
AVIATE_APP_DNS=analytics.example.internal
AVIATE_IDENTITY_DNS=analytics-id.example.internal
AVIATE_LAN_IP=192.0.2.10
AVIATE_TLS_DIR=/etc/aviate/tls
```

```sh
docker compose -f compose.yaml -f compose.onprem.yaml config --quiet
docker compose -f compose.yaml -f compose.onprem.yaml --profile quotewerks-nightly up -d --no-build --pull never
```

If the default identity bridge overlaps an existing network, set `AVIATE_IDENTITY_SUBNET` and `AVIATE_IDENTITY_DYNAMIC_RANGE`. Set `AVIATE_PROXY_ADDRESS` to an unused address within the subnet and outside the dynamic range. The proxy uses the supplied certificate and has no automatic certificate enrollment.

## Add users and assign roles

On a fresh deployment, sign in to `https://<keycloak-host>/admin/` with the bootstrap operator to create the first verified Analytics Admin. Move Keycloak administration to a permanent authorized operator account and retire the bootstrap account after confirming operator access.

From Analytics, an Admin opens **Account → Administration → Manage users in Keycloak**. In the Analytics realm, the Keycloak identity operator opens **Users → Add user**, adds the work email and name, and verifies the email through internal SMTP or verifies the employee's identity and address before marking it verified. Set a temporary password under **Credentials**, which the user changes at first sign-in. Under **Role mapping → Assign role → Filter by clients**, select a role from `aviate-analytics-web`.

| Role | Access |
| --- | --- |
| Staff | Standard reports |
| Management | Staff access plus specialist reporting, the full Data quality register, and source imports |
| Admin | Management access plus Analytics Administration |

The Analytics Admin role and Keycloak operator access are separate permissions. To let a designated Analytics Admin use their own work account in the Keycloak console, an authorized Keycloak operator can grant that account the `query-users`, `query-groups`, `manage-users`, and `view-clients` client roles from `realm-management` in the `aviate-analytics` realm. After the assignment, have the user sign out of the Keycloak console and sign in again. The user enrolls their own authenticator at first sign-in. Remove the previous client role when changing a user's access. For immediate removal, disable the user in Keycloak and revoke their sessions.

## Install the Tracker agent

On Windows, keep the two Tracker PowerShell scripts together. Create a JSON file in a protected directory and grant read access only to the task account and authorized administrators. Use the same token as the server. Set the path to a Tracker front end whose linked tables work for that account. Use UNC paths for network links because unattended tasks do not inherit interactive mapped drives.

```json
{
    "AnalyticsOrigin": "https://analytics.example.internal",
    "TrackerPath": "C:\\Aviate\\Tracker\\TrackerV3c.accdb",
    "Token": "<same dedicated TRACKER_AGENT_TOKEN>"
}
```

Run from an authorized Windows administrator session. Windows prompts for the dedicated service account's credentials and stores the task credential. Give the account permission to log on as a batch job, read Tracker and its links, and write its local log.

```powershell
powershell.exe -NoProfile -File scripts/install-tracker-refresh.ps1 -AgentConfig C:\Aviate\Private\tracker-agent.json -RunAs 'DOMAIN\svc-aviate-tracker'
```

After verifying the new agent, retire the old laptop Tracker task to avoid importing from two machines.

Use **Data quality → Source imports → Import now** from a Management or Admin account. The app shows queued, importing, completed, and failed states per source. Reload the dashboard to see the new report after both imports complete. Scheduled imports run from **3:00 a.m. Pacific** for QuoteWerks and **3:20 a.m. Pacific** for Tracker. Workers check for queued jobs about once a minute. Failed scheduled imports can retry after 15 minutes, and the last successful data remains available. Check the Docker logs for `qw-nightly` and the Windows task account's `%LOCALAPPDATA%\Aviate Analytics\tracker-refresh.log` for failures.
