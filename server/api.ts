import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db, pool } from "../db/client";
import { opportunities } from "../db/schema";
import { buildAnalytics } from "./analytics";
import { loadQuoteWerksAnalytics } from "./quotewerks-analytics";
import { listReportArchive, readArchivedReport } from "./report-archive";
import { cacheGet, cacheSet } from "./cache";
const token = process.env.API_TOKEN;
const managementToken = process.env.ANALYTICS_MANAGEMENT_TOKEN;
const mode = process.env.DATA_MODE;
if ((mode !== "demo" && mode !== "quotewerks") || !token || token.length < 24) {
    throw new Error(
        "An analytics data mode and an API token of at least 24 characters are required.",
    );
}
const dates = z
    .object({ from: z.iso.date(), to: z.iso.date() })
    .refine((v) => v.from <= v.to, "Invalid date range");
function readRange(params: URLSearchParams, from: string, to: string) {
    if (!params.has(from) && !params.has(to)) {
        return undefined;
    }
    const parsed = dates.safeParse({ from: params.get(from), to: params.get(to) });
    return parsed.success ? parsed.data : null;
}
const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(data));
    };
    try {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (req.method !== "GET") {
            return send(405, { error: "Method not allowed" });
        }
        if (url.pathname === "/health") {
            await pool.query("SELECT 1");
            return send(200, { status: "ok", mode });
        }
        const got = Buffer.from(req.headers.authorization ?? "");
        const expected = Buffer.from(`Bearer ${token}`);
        if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
            return send(401, { error: "Unauthorized" });
        }
        if (url.pathname !== "/api/v1/analytics") {
            return send(404, { error: "Not found" });
        }
        const range = readRange(url.searchParams, "from", "to");
        if (range === null) {
            return send(400, { error: "Invalid creation date range" });
        }
        if (mode === "quotewerks") {
            const awards = readRange(url.searchParams, "awardFrom", "awardTo");
            const purchases = readRange(url.searchParams, "purchaseFrom", "purchaseTo");
            const asOf = url.searchParams.get("asOf") ?? undefined;
            if (
                awards === null ||
                purchases === null ||
                (asOf !== undefined && !z.iso.date().safeParse(asOf).success)
            ) {
                return send(400, {
                    error: "Invalid award period, purchase period or outcomes date",
                });
            }
            const supplied = req.headers["x-analytics-management"];
            let management = false;
            if (typeof supplied === "string" && supplied.length) {
                const provided = Buffer.from(supplied);
                const allowed = Buffer.from(managementToken ?? "");
                if (
                    allowed.length < 24 ||
                    provided.length !== allowed.length ||
                    !timingSafeEqual(provided, allowed)
                ) {
                    return send(403, { error: "Management access denied" });
                }
                management = true;
            }

            const snapshot = url.searchParams.get("snapshot");
            if (snapshot !== null) {
                if (!management) {
                    return send(403, { error: "Management access required" });
                }
                if (!z.iso.date().safeParse(snapshot).success) {
                    return send(400, { error: "Invalid archived report date" });
                }

                const [report, archiveDates] = await Promise.all([
                    readArchivedReport(snapshot),
                    listReportArchive(),
                ]);
                if (!report) {
                    return send(404, { error: "No report was archived for this date" });
                }
                return send(200, { ...report, archiveDates });
            }

            const [analytics, archiveDates] = await Promise.all([
                loadQuoteWerksAnalytics({ cohort: range, awards, purchases, asOf }, management),
                management ? listReportArchive() : undefined,
            ]);
            return send(200, { ...analytics, ...(archiveDates ? { archiveDates } : {}) });
        }
        const { from, to } = range ?? { from: "2026-07-01", to: "2026-12-31" };
        const key = `aviate:demo:v2:analytics:${from}:${to}`;
        const cached = await cacheGet(key);
        if (cached) {
            return send(200, JSON.parse(cached));
        }
        const data = buildAnalytics(await db.select().from(opportunities), from, to);
        await cacheSet(key, JSON.stringify(data));
        return send(200, data);
    } catch (error) {
        console.error("Request failed", error instanceof Error ? error.message : "unknown");
        return send(503, { error: "Analytics temporarily unavailable" });
    }
});
server.listen(Number(process.env.API_PORT ?? 4000), process.env.API_HOST ?? "127.0.0.1", () =>
    console.log(`Analytics API listening in ${mode} mode`),
);
