import { db, pool } from "../db/client";
import { opportunities } from "../db/schema";
import { fixtures } from "./fixtures";
// This worker imports sample records only. A real QW adapter will be added after discovery.
try {
    if (process.env.DATA_MODE !== "demo") {
        throw new Error("Live QuoteWerks ingestion is not enabled.");
    }
    await db
        .insert(opportunities)
        .values(fixtures)
        .onConflictDoNothing({ target: opportunities.id });
    console.log(
        `Synthetic fixture import complete (${fixtures.length} records). No QuoteWerks connection.`,
    );
} finally {
    await pool.end();
}
