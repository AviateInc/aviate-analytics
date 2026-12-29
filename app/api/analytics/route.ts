import { currentAccount } from "../../../server/auth/session";
import { highestRole } from "../../../server/auth/roles";

export async function GET(request: Request) {
    if (!process.env.API_URL || !process.env.API_TOKEN) {
        return Response.json({ error: "Analytics API not configured" }, { status: 503 });
    }
    const url = new URL("/api/v1/analytics", process.env.API_URL);
    const params = new URL(request.url).searchParams;
    for (const name of [
        "from",
        "to",
        "awardFrom",
        "awardTo",
        "purchaseFrom",
        "purchaseTo",
        "asOf",
        "snapshot",
    ]) {
        const value = params.get(name);
        if (value !== null) {
            url.searchParams.set(name, value);
        }
    }

    try {
        const account = await currentAccount();
        const role = account && highestRole(account.roles);
        if (!role) {
            return Response.json(
                { error: "Sign in to view analytics" },
                { status: 401, headers: { "Cache-Control": "no-store" } },
            );
        }

        const headers = new Headers({
            Authorization: `Bearer ${process.env.API_TOKEN}`,
            "X-Analytics-Role": role,
        });

        const result = await fetch(url, {
            headers,
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
        });
        return new Response(await result.text(), {
            status: result.status,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
    } catch {
        return Response.json({ error: "Analytics API unavailable" }, { status: 503 });
    }
}
