import { authSettings } from "../../../server/auth/settings";

export async function GET() {
    const headers = { "Cache-Control": "no-store" };
    try {
        const settings = authSettings();
        if (settings) {
            return Response.json(
                { appOrigin: settings.origin, identityOrigin: new URL(settings.issuer).origin },
                { headers },
            );
        }
    } catch {
        // The desktop client can try again after server configuration is available.
    }
    return new Response(null, { status: 503, headers });
}
