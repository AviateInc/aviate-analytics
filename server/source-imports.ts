import { pool } from "../db/client";

export type ImportSource = "quotewerks" | "tracker";
type ImportState = "queued" | "running" | "succeeded" | "failed";

const expiry = "'2 hours'::interval";

export async function requestImports(userId: string, sources: ImportSource[]) {
    await pool.query(
        `INSERT INTO source_imports (source, state, requested_by)
         SELECT unnest($1::text[]), 'queued', $2
         ON CONFLICT (source) DO UPDATE SET run_id = gen_random_uuid(), state = 'queued',
             requested_by = EXCLUDED.requested_by, requested_at = clock_timestamp(),
             started_at = NULL, finished_at = NULL
         WHERE source_imports.state IN ('succeeded', 'failed')
             OR (source_imports.state = 'running' AND source_imports.started_at < now() - ${expiry})`,
        [sources, userId],
    );
}

export async function claimImport(source: ImportSource, scheduled: boolean) {
    const { rows } = await pool.query<{ run_id: string }>(
        `INSERT INTO source_imports (source, state, started_at)
         SELECT $1, 'running', clock_timestamp() WHERE $2
             OR EXISTS (SELECT 1 FROM source_imports WHERE source = $1 AND state = 'queued')
         ON CONFLICT (source) DO UPDATE SET state = 'running',
             run_id = CASE WHEN source_imports.state = 'queued' THEN source_imports.run_id
                 ELSE gen_random_uuid() END,
             requested_by = CASE WHEN source_imports.state = 'queued'
                 THEN source_imports.requested_by END,
             requested_at = CASE WHEN source_imports.state = 'queued'
                 THEN source_imports.requested_at ELSE clock_timestamp() END,
             started_at = clock_timestamp(), finished_at = NULL
         WHERE source_imports.state = 'queued'
             OR ($2 AND source_imports.state IN ('succeeded', 'failed')
                 AND source_imports.finished_at < now() - interval '15 minutes')
             OR ($2 AND source_imports.state = 'running' AND source_imports.started_at < now() - ${expiry})
         RETURNING run_id`,
        [source, scheduled],
    );
    return rows[0]?.run_id ?? null;
}

export async function finishImport(
    source: ImportSource,
    runId: string,
    success: boolean,
    db: Pick<typeof pool, "query"> = pool,
) {
    const result = await db.query(
        `UPDATE source_imports SET state = $3, finished_at = clock_timestamp()
         WHERE source = $1 AND run_id = $2 AND state = 'running'
             AND started_at >= now() - ${expiry}`,
        [source, runId, success ? "succeeded" : "failed"],
    );
    return result.rowCount === 1;
}

export async function importStatuses() {
    const { rows } = await pool.query<{
        source: ImportSource;
        state: ImportState;
        requested_at: Date;
        finished_at: Date | null;
    }>(`SELECT source, CASE WHEN state = 'running' AND started_at < now() - ${expiry}
          THEN 'failed' ELSE state END AS state, requested_at, finished_at
          FROM source_imports`);
    return rows;
}
