import { hasPermission } from "../../../server/auth/roles";
import { currentAccount } from "../../../server/auth/session";
import { sameOrigin } from "../../../server/auth/http";

async function importOperator() {
    const account = await currentAccount();
    return account && hasPermission(account.roles, "management:read") ? account : null;
}

async function collectionRequest(userId?: string) {
    const { COLLECTION_API_URL: origin, COLLECTION_API_TOKEN: token } = process.env;
    if (!origin || !token) {
        return new Response(null, { status: 503 });
    }

    try {
        const result = await fetch(new URL("/v1/imports", origin), {
            method: userId ? "POST" : "GET",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: userId ? JSON.stringify({ userId }) : undefined,
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        return new Response(result.body, {
            status: result.status,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
    } catch {
        return new Response(null, { status: 503 });
    }
}

export async function GET() {
    if (!(await importOperator())) {
        return new Response(null, { status: 403 });
    }
    return collectionRequest();
}

export async function POST(request: Request) {
    const account = await importOperator();
    if (!account || !sameOrigin(request)) {
        return new Response(null, { status: 403 });
    }
    return collectionRequest(account.user.id);
}
