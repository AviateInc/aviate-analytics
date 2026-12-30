# Aviate Analytics

Internal sales and contracting analytics for Aviate Enterprises, Inc. The dashboard can display synthetic fixtures or an imported QuoteWerks Desktop snapshot in PostgreSQL. The local Compose stack binds the dashboard and Keycloak to this workstation.

## Start locally (Docker Desktop or Docker Engine with Compose)

```powershell
Copy-Item .env.example .env
# Edit .env: assign a strong local PostgreSQL password and API token (24+ characters).
npm run auth:setup
docker compose up --build
```

Open http://127.0.0.1:3000. The Analytics Keycloak realm runs on http://127.0.0.1:8081 and stores credentials in its own PostgreSQL database. The app API and its databases stay on the Docker network. In demo mode the app uses synthetic records. `docker compose down` stops the services and preserves the named volumes.

### Internal accounts and MFA

This uses Aviate Supply’s Keycloak sign-in and MFA configuration with a separate `aviate-analytics` realm and `aviate-analytics-web` client. The Aviate Analytics theme covers sign-in, verification, MFA, account and administration screens. In the local Keycloak Admin Console, a designated identity operator creates employees’ accounts, verifies their work email, and assigns a client role. The local bootstrap operator credentials are in the ignored `.env` file. Account registration is disabled.

| Client role | Access |
| --- | --- |
| `staff` | Company totals, quote register and CSV, open workload, order activity, agencies, BPA purchases, and Data quality examples. |
| `management` | Staff access plus specialist and intake reports, restricted identities, historical reports, and the full exception register and CSV. |
| `admin` | Management access plus the Administration account and session directory. Provider role assignment and device recovery stay with authorized Keycloak operators. |

First-time sign-in uses a password and requires a six-digit authenticator code. In Microsoft Authenticator choose **Other account** and scan the Keycloak QR code. Subsequent logins require a current code. Employees can open **Account → Manage security settings** to manage their devices. Keycloak accepts compatible TOTP apps. The setup uses one-time codes. Push approvals would require Microsoft Entra integration. [Microsoft Authenticator setup](https://support.microsoft.com/en-us/authenticator/how-to-add-your-accounts-to-microsoft-authenticator)

Analytics follows Supply’s OIDC authorization-code flow with S256 PKCE, state, nonce and signed token verification. Browser sessions use opaque HttpOnly cookies. PostgreSQL stores hashed session IDs and encrypted provider tokens. Sessions expire after 30 minutes idle or eight hours total. Client role changes are picked up on token refresh. Keycloak session revocation also signs the user out of Analytics through back-channel logout. Run `docker compose exec -T web npm run auth:cleanup` periodically to purge expired sessions and logout receipts.

For an office deployment, use approved internal HTTPS origins and a managed Keycloak configuration with reviewed account provisioning, recovery and SMTP settings. Keep role assignment and user verification with approved operators. The Compose stack uses Keycloak’s local development configuration and loopback-only bindings. [Keycloak server administration](https://www.keycloak.org/docs/latest/server_admin/index.html)

## Developer checks

```powershell
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:keycloak # With the local Compose stack running
```

## Architecture

- `app/` — Next.js UI, a server-side API proxy (no token exposed to browsers).
- `server/` — Node.js HTTP API, demo worker, QuoteWerks importer, Redis cache and calculation logic.
- `db/` — Drizzle schema, PostgreSQL connection and initial migration.
- `tests/` — tests for win rate and quote-date cohort reconciliation.

The web service checks a Keycloak-backed session on every analytics request, derives the role server-side, and forwards it with the existing server-to-server bearer token. Redis caches demo date-range summaries for five minutes and falls back to PostgreSQL on errors.

## Light and dark mode

The moon/sun control in the top bar switches the dashboard between light and dark themes. The first visit follows the OS preference; an explicit selection is stored locally in the browser and used on future visits. Both modes retain the Aviate navy/gold identity.

## QuoteWerks Desktop 2024 import

Aviate's QuoteWerks Desktop database uses Microsoft SQL Server. In QuoteWerks, open **Help → About → System** to find the server and database name. Use a dedicated SQL login with `SELECT` access to `DocumentHeaders` and `DocumentItems`. [QuoteWerks instructions for locating the SQL settings](https://tickets.quotewerks.com/support/solutions/articles/9000175698-moving-quotewerks-with-a-sql-backend-to-a-new-server)

Put the `QW_SQL_*` settings from [.env.example](.env.example) in the ignored `.env.local` file. Enter the server, database, SQL username and password there. Set either `QW_SQL_PORT` or `QW_SQL_INSTANCE` if needed. `QW_SQL_SCHEMA` defaults to `dbo`. The connector uses SQL authentication with encrypted transport and certificate validation.

For a SQL Server certificate outside the default trust store, set `QW_SQL_CA_CERTIFICATE` to the Base64-encoded DER certificate for the private issuing CA or the verified self-signed server certificate. `QW_SQL_CERTIFICATE_NAME` can specify the expected certificate name when connecting to an IP address and requires an explicit trust anchor. When SQL Server's trusted certificate changes, update this setting before running the importer again.

First verify access to the catalog from the Windows workstation. Discovery reports schema, column names and types only.

```powershell
npm ci
npm run qw:discover
```

With the local Compose `.env` configured, run the one-shot import.

```powershell
docker compose run --build --rm qw-import
```

The worker reads document headers and their linked line items and prints the staged row counts. It copies document numbers, types, statuses, creation and expiration dates, revision references, Sales Rep, Prepared By, sold-to agency and contact, pretax subtotal, tax and profit. Line quantity uses QuoteWerks' `QtyTotal`, which includes quantity multipliers. PostgreSQL stores the records in `quote_werks.document_headers` and `quote_werks.document_items`. [QuoteWerks document header fields](https://info.quotewerks.com/knowledge-base/documentheaders-table-and-fields) [QuoteWerks quantity multipliers](https://info.quotewerks.com/knowledge-base/how-do-i-add-or-edit-products-and-services-in-a-native-product-database)

Each run replaces the two staging tables' contents in one PostgreSQL transaction. A failed refresh rolls back. The source is read in pages using SQL Server's normal read isolation, so run the refresh during a quiet period when you need counts that reconcile against a stable source. If Docker cannot reach SQL Server, `npm run qw:ingest` also runs from Windows with `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and, if needed, `PGPORT` set for a reachable PostgreSQL destination.

## Aviate reporting rules

Set `DATA_MODE=quotewerks` in the ignored Compose `.env` after an import and run `docker compose up -d --build`. The dashboard reads the local PostgreSQL snapshot. Its Refresh button reloads the report from that snapshot. `DATA_MODE=demo` selects the synthetic fixtures.

- **Opportunity** groups an Aviate base file while preserving Q, W, F and G prefixes and A, B and C variations. The original quote's `Created` field sets its cohort, with `DocDate` as a fallback. The latest active revision supplies the current status and pretax quote value. Original Sales Rep and original Prepared By remain separate. If the original quote is missing, its staff credit is unassigned.
- **Aviate DocStatus** is calculated in analytics. An active QuoteWerks `DocType = ORDER` record with a recognized base file can provide award or purchase evidence. Cancelled, voided, superseded, withdrawn, dead and explicitly pre-order records do not qualify. The earliest qualifying P1 or unnumbered purchase provides the single award and sets the linked opportunity's reporting DocStatus to `Order`. Invoice documents carry no award or purchase credit. Awards use order `DocDate` as the date proxy because the connected schema has no separate award date. The quote register and CSV show the source status and the qualifying award document.
- **Purchase** recognizes each distinct qualifying transaction by invoice number or purchase slot. P2 and later carry purchase dollars in their order-document month and never create another award. Purchase dollars follow each transaction's Sales Rep. BPA totals accumulate qualifying transactions through the outcomes date.
- **Lifecycle** maps Yellow to Open, Blue to Approved / Submitted, Purple to Sources Sought and Gray or Dead levels L1–L4 to Dead. Open and approved records become timed-out losses at 60 days from expiration or Document Date. A valid award supersedes a dead quote revision. Open records over 30 days remain flagged even when they have aged into a statistical loss.
- **Creation-cohort win rate** divides awards tied to dated quote opportunities by eligible quote opportunities, including open and approved opportunities. Sources Sought, withdrawn and review records are excluded. The three date ranges independently select cohorts, awards and purchases. The optional outcomes date cuts off future-dated source events. Current statuses come from the snapshot, so historical reports lack a full history of status changes.
- **Financial results** use `SubTotal` before tax and the recorded `ProfitAmount`, in USD. Margin uses orders with positive known subtotals and known profit. Weighted margin uses total profit over total subtotal for that subset. Simple average margin gives each included order equal weight. These figures measure QuoteWerks order activity. Accounting recognition and additional cost reconciliation remain separate.

Company totals, quote records and agency summaries are available to signed-in staff. Specialist reporting, intake and named customer contacts require the `management` or `admin` Keycloak client role.

In **Specialists**, compare Sales Reps across the selected periods or choose one rep to see monthly metrics and their quote register. Original Sales Rep owns opportunity and win credit. Latest active quote Sales Rep owns current assignment and workload. The source-open aging measure can include a timed-out statistical loss that QuoteWerks still marks open. Purchase value, profit and margin follow the Sales Rep on each qualifying order. Individual rows distinguish dollars from their own opportunities, other specialists' opportunities and opportunities with an unknown original owner.

**Order activity** counts active, noncancelled order-type documents by recorded status and document month in the purchase period. It totals their known pretax subtotals. Each source document counts once and multiple documents can describe the same purchase. The management view attributes these records to the Sales Rep on each document. Reporting awards, purchases and win rates use linked and deduplicated order documents. Staff loss counts combine explicit dead or lost cases with timed-out quotes.

`GET /api/v1/analytics` returns default periods for the configured mode. The live response's `reporting` object contains the Aviate measures. Use `from` and `to`, `awardFrom` and `awardTo`, `purchaseFrom` and `purchaseTo`, and `asOf` to control the windows. Missing date pairs default independently. Financial results are unavailable if the snapshot has eligible order documents but none can be resolved to distinct purchases.

### Nightly refresh

With `DATA_MODE=quotewerks` and `.env.local` configured, enable the QuoteWerks worker with `docker compose --profile quotewerks-nightly up -d`. It runs after 3 a.m. Pacific on the first available check each day and skips a day with a successful manual import. It waits for PostgreSQL and retries failed imports after 15 minutes. Use `docker compose logs qw-nightly` to see its status.

The current read-only source is the QuoteWerks Desktop v26 `QuoteWerks` database on `truenas:11433`. The importer uses the LAN address because that hostname does not resolve inside Docker on the current workstation. Its self-signed certificate is pinned to the previously observed fingerprint and validated on connect. A QuoteWerks Web REST adapter requires the tenant endpoint, authorized read-only API credentials and verified field mappings. [QuoteWerks Web REST API](https://info.quotewerks.com/knowledge-base/what-is-the-quotewerks-web-rest-api)

### Tracker status and purchase reconciliation

On the Windows workstation with Tracker installed, run this from the repository after starting Docker and the PostgreSQL service. Build the local analytics image first if it is missing.

```powershell
powershell.exe -NoProfile -File scripts/refresh-tracker.ps1
```

The script uses the current Windows user's Tracker links and opens the Access file and its recordsets read-only. It stages a single snapshot in PostgreSQL with records from the standard, Grainger, GSA, and roofing tables. It uses the Tracker file under the Windows user's app data by default. Use `-TrackerPath` for another installation. Failed imports leave the last successful snapshot available.

Run `powershell.exe -NoProfile -File scripts/install-tracker-refresh.ps1` once from the signed-in Tracker account to install or update its Windows task. The task runs at 3:20 a.m. Pacific on the Pacific-time workstation, checks again every 15 minutes through the day, and also checks at sign-in. After a successful daily import, those checks skip the source. A laptop that was off catches up after Windows sign-in, Docker startup, and PostgreSQL readiness. Web and API containers can be stopped during import. Success and failure details are recorded in `%LOCALAPPDATA%\Aviate Analytics\tracker-refresh.log`.

The dashboard flags missing imports and stale snapshots one hour after each source's scheduled start. Freshness uses the current Pacific date independently of the selected outcomes date.

With the Windows Tracker agent configured, managers can use **Data quality ? Source imports ? Import now** to queue both sources. The local Task Scheduler workflow above also remains available for workstation-based daily imports.

**Goals** lets Management and Admin users save an annual company target for confirmed pretax order value. Use the year selector to plan for next year or compare current-year booked orders with the target and monthly pace, using the same confirmed purchases as the live dashboard.

**Historical reports** in Management lists the daily report saved after both sources refresh for the same Pacific date. The saved report includes its original periods and can be exported from the usual dashboard views. Days before archiving began or days with missed refreshes have no saved report. The Outcomes as of date on the live report continues to use the current source snapshots.

With a Tracker snapshot present, Analytics corroborates QuoteWerks order-type documents by normalized base file and purchase number, using the invoice to check the match. Repeating an invoice across known purchases or opportunities is permitted when Tracker supports each match. Tracker PO receipt dates set the reporting period. QuoteWerks supplies pretax amounts, profit, original ownership, Prepared By, and the transaction Sales Rep. Unmatched orders without a literal QuoteWerks Order status and conflicting matches stay in the source exceptions. A cancellation status or date excludes the affected purchase. P2 and later remain purchase activity. A Tracker quote marked Awarded without qualifying first-order evidence needs review. Tracker’s Dropped status maps to Aviate DocStatus Dead and counts as an explicit loss, including when the Sources Sought flag is set. A qualifying first award still takes precedence. The Tracker Status field preserves the source value.

Tracker can recover a short numeric invoice prefix when the zero-padded invoice, base file and purchase agree. An unsuffixed QuoteWerks order can inherit a purchase number when Tracker links the exact invoice to a single purchase on that same base file. For a reused invoice on the same file, the QuoteWerks document date and pretax subtotal must exactly match one Tracker purchase and rule out the other purchase numbers. Missing or conflicting evidence leaves the order in review.

Under **Data quality**, management can search and export the complete exception register with the source, source date, status and reason. An unmatched Tracker order can show a possible QuoteWerks counterpart on a different file when there is one active QuoteWerks order with the same invoice and positive pretax subtotal within 14 days. Orders with a confirmed Tracker match are excluded from suggestions. The suggestion leaves both source records unresolved until the file relationship is verified.

**Documented order adjustments** in Data quality records source-backed corrections for Intake and QA. Management and admins can search by file, invoice, or evidence and export the matching entries. The register keeps the original QuoteWerks and Tracker references. Entries are documentation only and do not edit source records or change reporting totals. Historical reports retain the entries available when each report was archived.

An unmatched Grainger Tracker purchase can also show a KeepStock order as a review suggestion when the base file, invoice, and purchase number agree and the dates are within 14 days. The QuoteWerks document keeps its original `K` suffix. A suggestion does not credit an award or purchase.

Matched orders with different nonzero pretax subtotals are also listed in the exception register. An amount discrepancy leaves the confirmed award intact and retains the QuoteWerks value in the financial totals. Management can see both source amounts in the register and CSV.

The overview compares the creation-cohort win rate (awards divided by awards, losses, open and submitted quotes) with the decided quote win rate (awards divided by awards plus explicit and timed-out losses). Both exclude opportunities classified as Sources Sought, Withdrawn or Needs Review. The creation-cohort rate remains the headline measure.

### Edge cases and source checks

| Case | Reporting treatment |
| --- | --- |
| Order-type record with `Billed`, `Won`, `Open` or a color status | Use the document type as evidence if the order is active, its file number is recognized, and no explicit excluded status applies. Keep its recorded status for audit. An order marked `Quoted`, `Submitted` or `Submittal` stays in the review or recorded-activity totals. |
| Format outside Q/W/F/G with an optional A/B/C suffix | Flag the record for review. The snapshot contains legacy three-digit invoice prefixes and N, S and descriptive suffixes. The parser does not silently collapse these into standard files. |
| Order number drops its revision or the invoice is copied into an invoice document | Match the order to its base file and exclude the invoice copy. Keep the highest applicable active quote revision for quote value. |
| Same invoice appears on unrelated base files | Hold the conflicting invoice out of financial totals and surface the conflict. Duplicate representations within one file count once. |
| P2 appears without P1, or P1 has been cancelled | Recognize eligible follow-on dollars without inferring a unique win. Missing purchase numbers and conflicted invoice records remain review items. |
| Missing or inconsistent dates | A missing creation date falls back to Document Date. Undated awards and purchases stay outside period totals. Expiration before Document Date falls back to Document Date. |
| Quote transfers, conversion removes the original, or someone edits historical fields | Keep original owner and Prepared By where present. Leave original staff credit unassigned if only a revision or order remains. The source snapshot cannot reconstruct overwritten owners. |
| Missing subtotal or profit, zero value, refunds | Keep unknown subtotal or profit visible as missing. Margin uses positive known values. Negative financial values are retained in the reported totals. |
| Agency aliases or contacts sharing a name | Group by the reported agency name and by agency plus contact name. No verified agency or person identity crosswalk is available. |
