import { text } from "node:stream/consumers";
import { z } from "zod";
import { pool } from "../db/client";

const channel = z.enum(["standard", "grainger", "gsa", "roofing"]);
const sourceRow = z.object({ channel, id: z.string(), number: z.string(), status: z.string() });
const snapshot = z.object({
    quotes: z.array(
        sourceRow.extend({ color: z.string(), sourcesSought: z.string(), received: z.string() }),
    ),
    orders: z.array(
        sourceRow.extend({
            quoteNumber: z.string(),
            invoice: z.string(),
            workflow: z.string(),
            received: z.string(),
            cancelled: z.string(),
            subtotalCents: z.number().int().nullable().optional(),
        }),
    ),
});

try {
    const { quotes, orders } = snapshot.parse(JSON.parse(await text(process.stdin)));
    if (channel.options.some((name) => !quotes.some((row) => row.channel === name))) {
        throw new Error("Missing quote channel");
    }
    if (channel.options.some((name) => !orders.some((row) => row.channel === name))) {
        throw new Error("Missing order channel");
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('aviate:tracker:snapshot'))");
        await client.query(`
            CREATE SCHEMA IF NOT EXISTS tracker;
            CREATE TABLE IF NOT EXISTS tracker.snapshot (
                singleton boolean PRIMARY KEY CHECK (singleton),
                imported_at timestamptz NOT NULL,
                quotes jsonb NOT NULL,
                orders jsonb NOT NULL
            );
        `);
        await client.query(
            `INSERT INTO tracker.snapshot (singleton, imported_at, quotes, orders)
             VALUES (true, clock_timestamp(), $1, $2)
             ON CONFLICT (singleton) DO UPDATE SET imported_at = EXCLUDED.imported_at,
                quotes = EXCLUDED.quotes, orders = EXCLUDED.orders`,
            [JSON.stringify(quotes), JSON.stringify(orders)],
        );
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
    console.log(
        `Tracker import complete. ${quotes.length} quotes and ${orders.length} orders staged.`,
    );
} catch (error) {
    if (error instanceof z.ZodError) {
        const fields = error.issues
            .slice(0, 5)
            .map((issue) => issue.path.join("."))
            .join(", ");
        console.error(`Invalid Tracker snapshot fields: ${fields}.`);
    } else if (error instanceof SyntaxError) {
        console.error("Tracker snapshot input is incomplete or invalid JSON.");
    } else {
        console.error("Could not stage the Tracker snapshot.");
    }
    process.exitCode = 1;
} finally {
    await pool.end();
}
