import { createClient } from "redis";
const client = process.env.REDIS_URL
    ? createClient({
          url: process.env.REDIS_URL,
          socket: { connectTimeout: 2000, reconnectStrategy: false },
      })
    : null;
client?.on("error", () => {});
export async function cacheGet(key: string) {
    try {
        if (!client) {
            return null;
        }
        if (!client.isOpen) {
            await client.connect();
        }
        return await client.get(key);
    } catch {
        return null;
    }
}
export async function cacheSet(key: string, value: string) {
    try {
        if (client?.isReady) {
            await client.set(key, value, { EX: 300 });
        }
    } catch {
        /* fall back to Postgres */
    }
}
export async function closeCache() {
    if (client?.isOpen) {
        client.destroy();
    }
}
