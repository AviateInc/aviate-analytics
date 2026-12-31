import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function GET() {
    const headers = { "Cache-Control": "no-store" };
    try {
        const version = (await readFile(join(process.cwd(), ".next", "BUILD_ID"), "utf8")).trim();
        return new Response(version, { headers });
    } catch {
        return new Response(null, { status: 503, headers });
    }
}
