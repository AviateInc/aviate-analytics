export class RequestBodyTooLarge extends Error {}

export async function readBodyBytes(request: Request, maxBytes: number) {
    const reader = request.body?.getReader();
    if (!reader) {
        throw new Error("Missing request body");
    }

    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
        const { value, done } = await reader.read();
        if (done) {
            break;
        }

        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new RequestBodyTooLarge("Request body too large");
        }

        chunks.push(value);
    }

    return Buffer.concat(chunks);
}

export async function readBody(request: Request, maxBytes = 256_000) {
    return (await readBodyBytes(request, maxBytes)).toString("utf8");
}

export function sameOrigin(request: Request) {
    return !!process.env.APP_ORIGIN && request.headers.get("origin") === process.env.APP_ORIGIN;
}
