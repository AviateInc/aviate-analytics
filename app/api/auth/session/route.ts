import { currentAccount } from "../../../../server/auth/session";

export async function GET() {
    const account = await currentAccount();
    return Response.json(
        { authenticated: account !== null, account },
        { headers: { "Cache-Control": "no-store" } },
    );
}
