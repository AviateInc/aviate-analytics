# Aviate Analytics

Internal sales and contracting analytics for Aviate Enterprises, Inc. The dashboard uses synthetic fixtures. A separate local import stages data from QuoteWerks Desktop in PostgreSQL. Do not expose this build to the office network or use it for employee evaluation.

## Start locally (Docker Desktop or Docker Engine with Compose)

```powershell
Copy-Item .env.example .env
# Edit .env: assign a strong local PostgreSQL password and API token (24+ characters).
docker compose up --build
```

Open http://localhost:3000. Compose starts PostgreSQL, Redis, runs the migration and demo fixture import, then starts the separate Node.js API and Next.js web service. Only the web service is published, bound to localhost. No live source is contacted. Run `docker compose down` to stop (the PostgreSQL volume is retained).

## Developer checks

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

## Architecture

- `app/` — Next.js UI, a server-side API proxy (no token exposed to browsers).
- `server/` — Node.js HTTP API, demo worker, QuoteWerks importer, Redis cache and calculation logic.
- `db/` — Drizzle schema, PostgreSQL connection and initial migration.
- `tests/` — tests for win rate and quote-date cohort reconciliation.

The API uses a server-to-server bearer token. Redis caches demo date-range summaries for five minutes and falls back to PostgreSQL on errors.

## Light and dark mode

The moon/sun control in the top bar switches the dashboard between light and dark themes. The first visit follows the OS preference; an explicit selection is stored locally in the browser and used on future visits. Both modes retain the Aviate navy/gold identity.

## QuoteWerks Desktop 2024 import

Aviate's QuoteWerks Desktop database uses Microsoft SQL Server. In QuoteWerks, open **Help → About → System** to find the server and database name. Use a dedicated SQL login with `SELECT` access to `DocumentHeaders` and `DocumentItems`. [QuoteWerks instructions for locating the SQL settings](https://tickets.quotewerks.com/support/solutions/articles/9000175698-moving-quotewerks-with-a-sql-backend-to-a-new-server)

Put the `QW_SQL_*` settings from [.env.example](.env.example) in the ignored `.env.local` file. Enter the server, database, SQL username and password there. Set either `QW_SQL_PORT` or `QW_SQL_INSTANCE` if needed. `QW_SQL_SCHEMA` defaults to `dbo`. The connector uses SQL authentication with encrypted transport and certificate validation.

First verify access to the catalog from the Windows workstation. Discovery reports schema, column names and types only.

```powershell
npm ci
npm run qw:discover
```

With the local Compose `.env` configured, run the one-shot import.

```powershell
docker compose run --build --rm qw-import
```

The worker reads document headers and their linked line items and prints the staged row counts. It copies document numbers, types, statuses, dates, revision and project references, sales reps, customer company names, amounts, and selected item identifiers and prices. PostgreSQL stores the records in `quote_werks.document_headers` and `quote_werks.document_items`. [QuoteWerks document header fields](https://info.quotewerks.com/knowledge-base/documentheaders-table-and-fields)

Each run replaces the two staging tables' contents in one PostgreSQL transaction. A failed refresh rolls back. The source is read in pages using SQL Server's normal read isolation, so run the refresh during a quiet period when you need counts that reconcile against a stable source. If Docker cannot reach SQL Server, `npm run qw:ingest` also runs from Windows with `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and, if needed, `PGPORT` set for a reachable PostgreSQL destination.

The dashboard continues to use demo data. Live analytics require confirming Aviate's status mapping, quote revisions, quote-to-order conversion, and ownership rules, along with user authorization.

`GET /api/v1/analytics?from=2026-07-01&to=2026-12-31` returns demo quote-date cohort metrics, monthly counts, specialists and records. Win rate divides wins by wins plus losses and returns null for a cohort without decisions.
