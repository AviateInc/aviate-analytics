import { z } from "zod";
import { sameOrigin, readBody } from "../../../server/auth/http";
import { hasPermission } from "../../../server/auth/roles";
import { currentAccount } from "../../../server/auth/session";
import {
    loadFinancialGoal,
    maxGoalCents,
    saveFinancialGoal,
} from "../../../server/financial-goals";
import { pacificClock } from "../../../server/refresh-status";

const yearSchema = z.number().int().min(2000);
const settingsSchema = z.object({
    year: yearSchema,
    targetCents: z.number().int().min(1).max(maxGoalCents),
});

async function goalManager() {
    const account = await currentAccount();
    return account && hasPermission(account.roles, "management:read") ? account : null;
}

export async function GET(request: Request) {
    if (!(await goalManager())) {
        return new Response(null, { status: 403 });
    }
    const { day } = pacificClock(new Date());
    const nextYear = Number(day.slice(0, 4)) + 1;
    const param = new URL(request.url).searchParams.get("year");
    const year = param === null ? null : Number(param);
    if (year !== null && (!yearSchema.safeParse(year).success || year > nextYear)) {
        return Response.json({ error: "Choose a valid goal year." }, { status: 400 });
    }
    return Response.json(await loadFinancialGoal(year, day), {
        headers: { "Cache-Control": "no-store" },
    });
}

export async function PUT(request: Request) {
    const account = await goalManager();
    if (!account || !sameOrigin(request)) {
        return new Response(null, { status: 403 });
    }

    const input = await readBody(request, 2048)
        .then((body): unknown => JSON.parse(body))
        .catch(() => null);
    const goal = settingsSchema.safeParse(input);
    const maxYear = Number(pacificClock(new Date()).day.slice(0, 4)) + 1;
    if (!goal.success || goal.data.year > maxYear) {
        return Response.json(
            { error: "Choose a valid year and a positive target." },
            { status: 400 },
        );
    }

    const { year, targetCents } = goal.data;
    await saveFinancialGoal(year, targetCents, account.user.id);
    return Response.json({ targetCents }, { headers: { "Cache-Control": "no-store" } });
}
