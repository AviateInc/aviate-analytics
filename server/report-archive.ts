import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { pool } from "../db/client";
import type { AviateReport } from "./aviate-reporting";
import { loadQuoteWerksAnalytics } from "./quotewerks-analytics";
import { pacificClock } from "./refresh-status";

const compress = promisify(gzip);
const decompress = promisify(gunzip);

export async function listReportArchive() {
    const result = await pool.query<{ day: string }>(
        "SELECT report_day::text AS day FROM analytics_history.daily_reports ORDER BY report_day DESC",
    );
    return result.rows.map((row) => row.day);
}

export async function readArchivedReport(day: string) {
    const { rows } = await pool.query<{ captured_at: Date; report: Buffer }>(
        "SELECT captured_at, report FROM analytics_history.daily_reports WHERE report_day = $1",
        [day],
    );
    const snapshot = rows[0];
    if (!snapshot) {
        return null;
    }

    const reporting: AviateReport = JSON.parse(
        (await decompress(snapshot.report)).toString("utf8"),
    );
    return { reporting, archive: { day, capturedAt: snapshot.captured_at.toISOString() } };
}

export async function archiveDailyReport(day: string) {
    const { rows } = await pool.query<{ saved: boolean; tracker_day: string | null }>(
        `SELECT EXISTS (
             SELECT FROM analytics_history.daily_reports WHERE report_day = $1
         ) AS saved,
         (SELECT (imported_at AT TIME ZONE 'America/Los_Angeles')::date::text
          FROM tracker.snapshot WHERE singleton) AS tracker_day`,
        [day],
    );
    if (rows[0].saved) {
        return true;
    }
    if (rows[0].tracker_day !== day) {
        return false;
    }

    const { reporting } = await loadQuoteWerksAnalytics({ asOf: day }, true);
    if (
        !reporting.importedAt ||
        !reporting.tracker?.importedAt ||
        pacificClock(new Date(reporting.importedAt)).day !== day ||
        pacificClock(new Date(reporting.tracker.importedAt)).day !== day ||
        pacificClock(new Date()).day !== day
    ) {
        return false;
    }

    await pool.query(
        `INSERT INTO analytics_history.daily_reports (report_day, captured_at, report)
         VALUES ($1, clock_timestamp(), $2) ON CONFLICT (report_day) DO NOTHING`,
        [day, await compress(JSON.stringify(reporting))],
    );
    return true;
}
