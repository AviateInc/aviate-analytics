import { randomBytes } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

const path = new URL("../.env", import.meta.url);
const existing = await readFile(path, "utf8").catch((error) => {
    if (error.code !== "ENOENT") {
        throw error;
    }
    return "";
});
const env = parseEnv(existing);
const randomSecret = () => randomBytes(32).toString("base64url");
const appOrigin = env.APP_ORIGIN ?? `http://127.0.0.1:${env.WEB_PORT ?? 3000}`;
const identityOrigin = env.KEYCLOAK_ORIGIN ?? `http://127.0.0.1:${env.KEYCLOAK_PORT ?? 8081}`;

for (const value of [appOrigin, identityOrigin]) {
    const origin = new URL(value);
    if (origin.origin !== value || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
        throw new Error(
            "This setup command requires canonical loopback origins for local development.",
        );
    }
}

const secretNames = [
    "AUTH_SECRET",
    "KEYCLOAK_CLIENT_SECRET",
    "KEYCLOAK_ADMIN_PASSWORD",
    "KEYCLOAK_POSTGRES_PASSWORD",
];
for (const name of secretNames) {
    if (name in env && (env[name].length < 32 || env[name].startsWith("replace-"))) {
        throw new Error(`Configure a strong value for ${name} in .env before running setup.`);
    }
}

const additions = {
    AUTH_ENABLED: "true",
    APP_ORIGIN: appOrigin,
    KEYCLOAK_ORIGIN: identityOrigin,
    KEYCLOAK_ISSUER: identityOrigin + "/realms/aviate-analytics",
    KEYCLOAK_CLIENT_ID: "aviate-analytics-web",
    KEYCLOAK_ADMIN_USERNAME: "analytics-operator",
    KEYCLOAK_ALLOW_HTTP: "true",
    ...Object.fromEntries(secretNames.map((name) => [name, randomSecret()])),
};
const missing = Object.entries(additions).filter(([key]) => !(key in env));
if (missing.length) {
    const block = missing.map(([key, value]) => `${key}=${value}`).join("\n");
    await appendFile(path, "\n# Aviate Analytics local Keycloak\n" + block + "\n", { mode: 0o600 });
}
console.log("Local Keycloak settings are ready in .env.");
