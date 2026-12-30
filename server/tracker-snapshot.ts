import { z } from "zod";
import { pool } from "../db/client";
import { finishImport } from "./source-imports";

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

export async function stageTrackerSnapshot(input: unknown, runId?: string) {
    const { quotes, orders } = snapshot.parse(input);
    if (channel.options.some((name) => !quotes.some((row) => row.channel === name))) {
        throw new Error("Missing quote channel");
    }
    if (channel.options.some((name) => !orders.some((row) => row.channel === name))) {
        throw new Error("Missing order channel");
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        if (runId && !(await finishImport("tracker", runId, true, client))) {
            await client.query("ROLLBACK");
            return null;
        }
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
    return { quotes: quotes.length, orders: orders.length };
}
