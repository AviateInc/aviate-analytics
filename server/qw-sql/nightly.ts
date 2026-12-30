import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pool } from "../../db/client";
import { dailyRefreshMinute, pacificClock } from "../refresh-status";
import { archiveDailyReport } from "../report-archive";
import { claimImport, finishImport } from "../source-imports";

if (process.env.DATA_MODE === "demo") {
    console.log("QuoteWerks imports are disabled in demo mode.");
    process.exit(0);
}

const checkInterval = 60_000;
const importRetryInterval = 15 * checkInterval;

async function refreshedToday(day: string) {
    const { rows } = await pool.query<{ imported_at: Date }>(
        "SELECT imported_at FROM quote_werks.import_state WHERE singleton",
    );
    return rows.length > 0 && pacificClock(rows[0].imported_at).day === day;
}

function refresh() {
    return new Promise<boolean>((resolve) => {
        const child = spawn(process.execPath, ["--import", "tsx", "server/qw-sql/ingest.ts"], {
            stdio: "inherit",
            timeout: 105 * 60_000,
            killSignal: "SIGKILL",
        });
        child.once("error", () => resolve(false));
        child.once("exit", (code) => resolve(code === 0));
    });
}

let completedDay = "";
let lastDatabaseWarning = 0;
let archivedDay = "";
let nextArchiveCheck = 0;
console.log("QuoteWerks nightly refresh enabled for 03:00 Pacific time.");

for (;;) {
    const now = new Date();
    const { day, minuteOfDay } = pacificClock(now);

    try {
        if (minuteOfDay >= dailyRefreshMinute.quoteWerks && completedDay !== day) {
            if (
                await refreshedToday(day).catch((error) => {
                    if (error?.code === "42P01" || error?.code === "3F000") {
                        return false;
                    }
                    throw error;
                })
            ) {
                completedDay = day;
            }
        }
        const scheduled = minuteOfDay >= dailyRefreshMinute.quoteWerks && completedDay !== day;
        const runId = await claimImport("quotewerks", scheduled);
        if (runId) {
            const success = await refresh();
            await finishImport("quotewerks", runId, success);
            if (success) {
                completedDay = pacificClock(new Date()).day;
            } else {
                console.error(
                    "QuoteWerks refresh failed. The last successful snapshot is still available.",
                );
            }
        }
    } catch {
        if (now.getTime() - lastDatabaseWarning >= importRetryInterval) {
            lastDatabaseWarning = now.getTime();
            console.error(
                "PostgreSQL is unavailable for the QuoteWerks refresh. Waiting for it to recover.",
            );
        }
    }

    if (completedDay === day && archivedDay !== day && now.getTime() >= nextArchiveCheck) {
        nextArchiveCheck = now.getTime() + importRetryInterval;
        try {
            if (await archiveDailyReport(day)) {
                archivedDay = day;
                console.log(`Daily analytics archive available for ${day}.`);
            }
        } catch (error) {
            const code = error instanceof Error && "code" in error ? error.code : null;
            if (code !== "42P01" && code !== "3F000") {
                console.error(
                    "Daily analytics archive could not be saved. Retrying in 15 minutes.",
                );
            }
        }
    }

    await delay(checkInterval);
}
