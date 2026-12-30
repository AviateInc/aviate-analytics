import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pool } from "../../../../db/client";
import { readBody, RequestBodyTooLarge } from "../../../../server/auth/http";
import { dailyRefreshMinute, pacificClock } from "../../../../server/refresh-status";
import { claimImport, finishImport } from "../../../../server/source-imports";
import { stageTrackerSnapshot } from "../../../../server/tracker-snapshot";

const maxSnapshotBytes = 128 * 1024 * 1024;

function authorized(request: Request) {
    const token = process.env.TRACKER_AGENT_TOKEN;
    const actual = Buffer.from(request.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${token}`);
    return (
        !!token &&
        token.length >= 32 &&
        actual.length === expected.length &&
        timingSafeEqual(actual, expected)
    );
}

export async function POST(request: Request) {
    if (!authorized(request)) {
        return new Response(null, { status: 403 });
    }
    const { day, minuteOfDay } = pacificClock(new Date());
    let scheduled = minuteOfDay >= dailyRefreshMinute.tracker;
    if (scheduled) {
        try {
            const { rows } = await pool.query<{ imported_at: Date }>(
                "SELECT imported_at FROM tracker.snapshot WHERE singleton",
            );
            scheduled = !rows[0] || pacificClock(rows[0].imported_at).day !== day;
        } catch (error) {
            const code = error instanceof Error && "code" in error ? error.code : null;
            if (code !== "42P01" && code !== "3F000") {
                throw error;
            }
        }
    }
    return Response.json({ runId: await claimImport("tracker", scheduled) });
}

export async function PUT(request: Request) {
    if (!authorized(request)) {
        return new Response(null, { status: 403 });
    }
    const run = z.uuid().safeParse(request.headers.get("x-import-id"));
    if (!run.success) {
        return new Response(null, { status: 400 });
    }
    try {
        const counts = await stageTrackerSnapshot(
            JSON.parse(await readBody(request, maxSnapshotBytes)),
            run.data,
        );
        return counts ? Response.json(counts) : new Response(null, { status: 409 });
    } catch (error) {
        await finishImport("tracker", run.data, false);
        if (error instanceof RequestBodyTooLarge) {
            return new Response(null, { status: 413 });
        }
        if (error instanceof SyntaxError || error instanceof z.ZodError) {
            return new Response(null, { status: 400 });
        }
        console.error("Tracker snapshot could not be staged.");
        return new Response(null, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    if (!authorized(request)) {
        return new Response(null, { status: 403 });
    }
    const run = z.uuid().safeParse(request.headers.get("x-import-id"));
    if (!run.success) {
        return new Response(null, { status: 400 });
    }
    await finishImport("tracker", run.data, false);
    return new Response(null, { status: 204 });
}
