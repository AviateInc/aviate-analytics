import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pool } from "../../db/client";
import { dailyRefreshMinute, pacificClock } from "../refresh-status";
import { archiveDailyReport } from "../report-archive";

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
        });
        child.once("error", () => resolve(false));
        child.once("exit", (code) => resolve(code === 0));
    });
}

let completedDay = "";
let nextImportAttempt = 0;
let lastDatabaseWarning = 0;
let archivedDay = "";
let nextArchiveCheck = 0;
console.log("QuoteWerks nightly refresh enabled for 03:00 Pacific time.");

for (;;) {
    const now = new Date();
    const { day, minuteOfDay } = pacificClock(now);

    if (
        minuteOfDay >= dailyRefreshMinute.quoteWerks &&
        day !== completedDay &&
        now.getTime() >= nextImportAttempt
    ) {
        try {
            const current = await refreshedToday(day).catch((error) => {
                if (error?.code === "42P01" || error?.code === "3F000") {
                    return false;
                }
                throw error;
            });

            if (current) {
                completedDay = day;
                console.log("The QuoteWerks snapshot has already been refreshed today.");
            } else if (await refresh()) {
                completedDay = pacificClock(new Date()).day;
            } else {
                nextImportAttempt = Date.now() + importRetryInterval;
                console.error(
                    "Nightly QuoteWerks refresh failed. The last successful snapshot is still available. Retrying in 15 minutes.",
                );
            }
        } catch {
            if (now.getTime() - lastDatabaseWarning >= importRetryInterval) {
                lastDatabaseWarning = now.getTime();
                console.error(
                    "PostgreSQL is unavailable for the QuoteWerks refresh. Waiting for it to recover.",
                );
            }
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
