import { hasPermission } from "../../../server/auth/roles";
import { currentAccount } from "../../../server/auth/session";
import { sameOrigin } from "../../../server/auth/http";
import { importStatuses, requestImports, type ImportSource } from "../../../server/source-imports";

async function importOperator() {
    const account = await currentAccount();
    return account && hasPermission(account.roles, "management:read") ? account : null;
}

function enabledSources(): ImportSource[] {
    return process.env.TRACKER_AGENT_TOKEN ? ["quotewerks", "tracker"] : ["quotewerks"];
}

export async function GET() {
    if (!(await importOperator())) {
        return new Response(null, { status: 403 });
    }
    return Response.json({ enabled: enabledSources(), jobs: await importStatuses() });
}

export async function POST(request: Request) {
    const account = await importOperator();
    if (!account || !sameOrigin(request)) {
        return new Response(null, { status: 403 });
    }
    if (process.env.DATA_MODE !== "quotewerks") {
        return new Response(null, { status: 409 });
    }
    await requestImports(account.user.id, enabledSources());
    return Response.json(
        { enabled: enabledSources(), jobs: await importStatuses() },
        { status: 202 },
    );
}
