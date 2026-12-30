import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { z } from "zod";
import { pool } from "../db/client";
import { dailyRefreshMinute, pacificClock } from "./refresh-status";
import {
    claimImport,
    finishImport,
    importStatuses,
    requestImports,
    type ImportSource,
} from "./source-imports";
import { stageTrackerSnapshot } from "./tracker-snapshot";

const dashboardToken = process.env.COLLECTION_API_TOKEN;
const trackerToken = process.env.TRACKER_AGENT_TOKEN;
const live = process.env.DATA_MODE === "quotewerks";
const trackerEnabled = live && !!trackerToken && trackerToken.length >= 32;

if (!dashboardToken || dashboardToken.length < 24) {
    throw new Error("Set a collection API token with at least 24 characters.");
}
if (trackerToken && (trackerToken.length < 32 || trackerToken === dashboardToken)) {
    throw new Error("Use a separate Tracker collector token of at least 32 characters.");
}

const enabled: ImportSource[] = !live
    ? []
    : trackerEnabled
      ? ["quotewerks", "tracker"]
      : ["quotewerks"];
class BodyTooLarge extends Error {}

function authorized(request: IncomingMessage, secret: string | undefined) {
    const supplied = Buffer.from(request.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    return !!secret && supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > limit) {
            request.resume();
            throw new BodyTooLarge();
        }
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
}

async function trackerDue() {
    const { day, minuteOfDay } = pacificClock(new Date());
    if (minuteOfDay < dailyRefreshMinute.tracker) {
        return false;
    }

    try {
        const { rows } = await pool.query<{ imported_at: Date }>(
            "SELECT imported_at FROM tracker.snapshot WHERE singleton",
        );
        return !rows[0] || pacificClock(rows[0].imported_at).day !== day;
    } catch (error) {
        const code = error instanceof Error && "code" in error ? error.code : null;
        if (code === "42P01" || code === "3F000") {
            return true;
        }
        throw error;
    }
}

createServer(async (request, response) => {
    function send(status: number, body?: unknown) {
        response.writeHead(status, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
        });
        response.end(body === undefined ? undefined : JSON.stringify(body));
    }

    try {
        const path = new URL(request.url ?? "/", "http://localhost").pathname;
        if (path === "/health" && request.method === "GET") {
            await pool.query("SELECT 1 FROM source_imports LIMIT 1");
            return send(200, { status: "ok" });
        }

        if (path === "/v1/imports") {
            if (!authorized(request, dashboardToken)) {
                return send(403);
            }
            if (request.method === "GET") {
                return send(200, { enabled, jobs: await importStatuses() });
            }
            if (request.method === "POST") {
                if (!live) {
                    return send(409);
                }
                const input = z.object({ userId: z.uuid() }).parse(await readJson(request, 2048));
                await requestImports(input.userId, enabled);
                return send(202, { enabled, jobs: await importStatuses() });
            }
            return send(405);
        }

        if (path !== "/api/collection/v1/tracker") {
            return send(404);
        }
        if (!trackerEnabled || !authorized(request, trackerToken)) {
            return send(403);
        }
        if (request.method === "POST") {
            return send(200, { runId: await claimImport("tracker", await trackerDue()) });
        }
        if (request.method !== "PUT" && request.method !== "DELETE") {
            return send(405);
        }
        const runId = z.uuid().parse(request.headers["x-import-id"]);
        if (request.method === "DELETE") {
            await finishImport("tracker", runId, false);
            return send(204);
        }
        try {
            const counts = await stageTrackerSnapshot(
                await readJson(request, 128 * 1024 * 1024),
                runId,
            );
            return counts ? send(200, counts) : send(409);
        } catch (error) {
            await finishImport("tracker", runId, false);
            throw error;
        }
    } catch (error) {
        if (error instanceof BodyTooLarge) {
            return send(413);
        }
        if (error instanceof SyntaxError || error instanceof z.ZodError) {
            return send(400);
        }
        console.error("Collection API request failed.");
        return send(503);
    }
}).listen(4100, process.env.COLLECTION_HOST ?? "127.0.0.1", () => {
    console.log("Aviate collection API listening.");
});
