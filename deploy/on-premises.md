# On-premises Aviate Analytics

Run the Compose stack on an always-on Linux Docker host or VM. On TrueNAS, use a Linux VM with a separate LAN address so Nginx can use port 443 without sharing the NAS administration address. Nginx serves the two HTTPS names and forwards Analytics requests to Next.js and identity requests to Keycloak. Run the Tracker agent on an always-on Windows machine with the compatible Access DAO runtime, a working Tracker front end, and access to the linked tables under its task account. The Windows agent only needs HTTPS to Analytics and access to Tracker. QuoteWerks connects directly from Docker to the internal SQL Server using the existing read-only SQL login and validated TLS.

## Install the server

1. Point two internal DNS names at the host's LAN IP. Obtain a certificate valid for both names from the company CA. Put the PEM certificate chain in `server.pem`, its private key in `server-key.pem`, and the trusted CA chain in `ca.pem` in a protected directory outside this repository. Domain clients and the Tracker host must trust the CA.
2. Create the server's ignored `.env` from `.env.example`. Set the variables below. Generate separate random values of at least 32 characters for `POSTGRES_PASSWORD`, `API_TOKEN`, `AUTH_SECRET`, `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_ADMIN_PASSWORD`, `KEYCLOAK_POSTGRES_PASSWORD`, `COLLECTION_API_TOKEN`, and `TRACKER_AGENT_TOKEN`. Keep the environment files readable only by deployment operators. Configure QuoteWerks in the ignored `.env.local` using the read-only SQL settings and IT's certificate details.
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

## Install the Tracker collector

Build the Windows executable on a machine with the .NET 10 SDK. Choose `win-x64` or `win-x86` to match the Access Database Engine installed on the Tracker host.

```text
dotnet publish collectors/tracker/Aviate.Tracker.Collector.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:DebugType=None
```

Copy the published executable and any published companion files to a directory on the Windows collector host. Create a separate JSON config in a protected directory. Give the task account and authorized administrators read access to the config. Use the same Tracker token as the server and a Tracker front end whose linked tables work for the task account. Use UNC paths for network links to support background execution.

```json
{
    "CollectionOrigin": "https://analytics.example.internal",
    "TrackerPath": "C:\\Aviate\\Tracker\\TrackerV3c.accdb",
    "Token": "<same dedicated TRACKER_AGENT_TOKEN>"
}
```

Run the following source check under the intended task account. It reads the Tracker source without uploading a snapshot.

```text
Aviate.Tracker.Collector.exe --check-source "C:\Aviate\Tracker\TrackerV3c.accdb"
```

In Windows Task Scheduler, create a task that runs `Aviate.Tracker.Collector.exe` with the absolute JSON config path as its sole argument. Repeat every minute indefinitely and select **Do not start a new instance**. Set the task to run whether the designated Windows account is signed in or not. The account needs permission to log on as a batch job, use the Tracker links, and write its log. Disable the previous Tracker refresh task after verifying the replacement.

The collector only needs outbound HTTPS. Nginx forwards its exact endpoint to the Collection API. The dashboard's queue and job-status endpoints stay on the Docker network. On a development laptop, the collector can use `http://127.0.0.1:4100`.

The Collection API uses two credentials with separate scopes.

| Method and path | Credential | Result |
| --- | --- | --- |
| `GET /v1/imports` | Dashboard collection token | Configured sources and recent job states |
| `POST /v1/imports` | Dashboard collection token | Queue a refresh for the authenticated Analytics manager |
| `POST /api/collection/v1/tracker` | Tracker collector token | Claim a due or queued run |
| `PUT /api/collection/v1/tracker` | Tracker collector token and run ID | Validate and stage the Tracker snapshot |
| `DELETE /api/collection/v1/tracker` | Tracker collector token and run ID | Report a failed Tracker run |

Use **Data quality ? Source imports ? Import now** to queue both sources. QuoteWerks is due at **3:00 a.m. Pacific** and Tracker at **3:20 a.m. Pacific**. Failed scheduled jobs can retry after 15 minutes. A failed upload preserves the last successful snapshot. For logs, check `docker compose logs collection-api qw-nightly` and the Windows task account's `%LOCALAPPDATA%\Aviate Analytics\tracker-collector.log`.


## Deploy updates from GitHub

The repository's **Publish Aviate Analytics** workflow builds pushes to `main`. Install the initial on-premises stack first. Configure a dedicated Linux GitHub Actions runner with the `aviate-analytics-deploy` label and access to the production Docker engine. The runner needs outbound access to GitHub. Employee PCs continue to connect to Analytics over the LAN.

Create the `analytics-on-premises` environment in the GitHub repository and limit deployment to the protected `main` branch. Set the repository variable `AVIATE_ON_PREM_DEPLOY_PATH` to the deployment root containing the production `.env` and `.env.local` on the runner. Use an absolute `AVIATE_TLS_DIR` in `.env`. Keep the base PostgreSQL, Redis, Keycloak, and Nginx images preloaded on the deployment host. Use the existing `aviate-analytics` Compose project name to keep its database volumes.

The runner keeps deployment configuration by commit, loads the built image, starts the Docker services, and checks the release ID returned by the web service. Keep the deployment directory and its secrets accessible only to the deployment account. Desktop clients receive feature releases from this internal service. See the [Windows desktop setup](../desktop/README.md) for installation.
