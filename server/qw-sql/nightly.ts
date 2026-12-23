import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pool } from "../../db/client";

const calendar = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
});

const localParts = (date: Date) => Object.fromEntries(calendar.formatToParts(date).map((part) => [part.type, part.value]));
const localDay = (parts: Record<string, string>) => [parts.year, parts.month, parts.day].join("-");

async function refreshedToday(day: string) {
    const { rows } = await pool.query<{ imported_at: Date }>(
        "SELECT imported_at FROM quote_werks.import_state WHERE singleton",
    );
    return rows.length > 0 && localDay(localParts(rows[0].imported_at)) === day;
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

let attemptedDay = "";
console.log("QuoteWerks nightly refresh enabled for 03:00 Pacific time.");

for (;;) {
    const now = localParts(new Date());
    const day = localDay(now);
    
    if (Number(now.hour) >= 3 && day !== attemptedDay) {
        try {
            const current = await refreshedToday(day).catch((error) => {
                if (error?.code === "42P01") {
                    return false;
                }
                throw error;
            });

            attemptedDay = day;

            if (current) {
                console.log("The QuoteWerks snapshot has already been refreshed today.");
            } else if (!(await refresh())) {
                console.error(
                    "Nightly QuoteWerks refresh failed. The last successful snapshot is still available.",
                );
            }
        } catch {
            console.error("Could not check PostgreSQL for the nightly QuoteWerks refresh.");
        }
    }
    
    await delay(60_000);
}
