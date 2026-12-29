import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";

const root = new URL("../", import.meta.url);
const env = parseEnv(await readFile(new URL(".env", root), "utf8"));
const app = new URL(env.APP_ORIGIN);
const issuer = new URL(env.KEYCLOAK_ISSUER);
for (const url of [app, issuer]) {
    assert.ok(
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
        "Use the local Compose stack",
    );
}
assert.equal(issuer.pathname, "/realms/aviate-analytics");
const adminBase = issuer.origin + "/admin" + issuer.pathname;
const fixtureIds = [];

function otp(secret, now = Date.now()) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
    const digest = createHmac("sha1", secret).update(counter).digest();
    const offset = digest.at(-1) & 15;
    return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function browser(url, jar, options = {}) {
    const headers = new Headers(options.headers);
    headers.set("cookie", [...jar].map(([key, value]) => `${key}=${value}`).join("; "));
    const result = await fetch(url, {
        ...options,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
    });
    for (const cookie of result.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0];
        const index = pair.indexOf("=");
        const key = pair.slice(0, index);
        const value = pair.slice(index + 1);
        if (!value || /max-age=0(?:;|$)/i.test(cookie)) {
            jar.delete(key);
        } else {
            jar.set(key, value);
        }
    }
    return result;
}

function postForm(origin, fields) {
    return {
        method: "POST",
        headers: { origin, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields),
    };
}

async function adminToken() {
    const response = await fetch(
        new URL("/realms/master/protocol/openid-connect/token", issuer),
        postForm(issuer.origin, {
            grant_type: "password",
            client_id: "admin-cli",
            username: env.KEYCLOAK_ADMIN_USERNAME,
            password: env.KEYCLOAK_ADMIN_PASSWORD,
        }),
    );
    assert.equal(response.status, 200, "Local Keycloak operator login");
    return (await response.json()).access_token;
}

let operator = await adminToken();
async function admin(path, method = "GET", body) {
    return fetch(adminBase + path, {
        method,
        headers: { Authorization: `Bearer ${operator}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
    });
}

async function fixture(role) {
    const username = "analytics-e2e-" + randomUUID();
    const password = randomBytes(32).toString("base64url");
    const created = await admin("/users", "POST", {
        username,
        email: username + "@example.test",
        emailVerified: true,
        enabled: true,
        firstName: "Disposable",
        lastName: "Analytics Test",
        credentials: [{ type: "password", value: password, temporary: false }],
        requiredActions: ["CONFIGURE_TOTP"],
    });
    assert.equal(created.status, 201);
    const id = new URL(created.headers.get("location")).pathname.split("/").at(-1);
    assert.match(id, /^[a-f0-9-]{36}$/i);
    fixtureIds.push(id);
    if (role) {
        const response = await admin("/clients?clientId=aviate-analytics-web");
        assert.equal(response.status, 200);
        const [client] = await response.json();
        const definition = await admin(`/clients/${client.id}/roles/${role}`);
        assert.equal(definition.status, 200);
        assert.equal(
            (
                await admin(`/users/${id}/role-mappings/clients/${client.id}`, "POST", [
                    await definition.json(),
                ])
            ).status,
            204,
        );
    }
    return { id, username, password, provider: new Map(), app: new Map() };
}

function formAction(html, id) {
    const tag = html.match(/<form\b[^>]*>/g)?.find((form) => form.includes('id="' + id + '"'));
    const action = tag?.match(/action="([^"]+)"/)?.[1];
    assert.ok(action, `Expected Keycloak form ${id}`);
    const url = new URL(action.replaceAll("&amp;", "&"), issuer);
    assert.equal(url.origin, issuer.origin);
    return url;
}

async function followProvider(response, jar) {
    for (let attempt = 0; attempt < 8 && [302, 303].includes(response.status); attempt++) {
        const next = new URL(response.headers.get("location"), issuer);
        if (next.origin !== issuer.origin) {
            break;
        }
        response = await browser(next, jar);
    }
    return response;
}

async function signIn(user, { denied = false, verifyEnrolled = false } = {}) {
    const start = await browser(
        new URL("/api/auth/login", app),
        user.app,
        postForm(app.origin, { theme: "dark" }),
    );
    assert.equal(start.status, 303);
    const authorize = new URL(start.headers.get("location"));
    assert.equal(authorize.origin, issuer.origin);
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    assert.ok(authorize.searchParams.has("state") && authorize.searchParams.has("nonce"));
    const passwordPage = await (await browser(authorize, user.provider)).text();
    assert.match(passwordPage, /aviate\.css/);
    const challenged = await followProvider(
        await browser(
            formAction(passwordPage, "kc-form-login"),
            user.provider,
            postForm(issuer.origin, {
                username: user.username,
                password: user.password,
            }),
        ),
        user.provider,
    );
    assert.equal(challenged.status, 200, "Password sign-in must require MFA");
    assert.equal((await browser(new URL("/api/analytics", app), user.app)).status, 401);

    let prompt = await challenged.text();
    let accepted;
    if (verifyEnrolled) {
        const expired = await browser(
            formAction(prompt, "kc-otp-login-form"),
            user.provider,
            postForm(issuer.origin, {
                otp: otp(user.seed, Date.now() - 120_000),
            }),
        );
        assert.equal(expired.status, 200, "Expired OTP must be rejected");
        prompt = await expired.text();
        await delay(1300);
        accepted = await browser(
            formAction(prompt, "kc-otp-login-form"),
            user.provider,
            postForm(issuer.origin, {
                otp: otp(user.seed, Date.now() + 30_000),
            }),
        );
    } else {
        assert.match(prompt, /Set up Microsoft Authenticator/);
        assert.match(prompt, /kc-totp-secret-qr-code/);
        const secret = prompt.match(/name="totpSecret"\s+value="([^"]+)"/)?.[1];
        assert.ok(secret, "OTP enrollment must issue a fixture seed");
        user.seed = secret;
        const code = otp(secret);
        const enroll = (html, totp) =>
            browser(
                formAction(html, "kc-totp-settings-form"),
                user.provider,
                postForm(issuer.origin, {
                    totpSecret: secret,
                    totp,
                    userLabel: "Disposable verification device",
                }),
            );
        const invalid = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
        const rejected = await enroll(prompt, invalid);
        assert.equal(rejected.status, 200, "Invalid enrollment code must be rejected");
        accepted = await enroll(await rejected.text(), otp(secret));
    }

    const result = await followProvider(accepted, user.provider);
    assert.ok([302, 303].includes(result.status), "Valid MFA must complete authentication");
    const callback = new URL(result.headers.get("location"));
    assert.equal(callback.origin, app.origin);
    assert.equal(callback.pathname, "/api/auth/callback");
    const complete = await browser(callback, user.app);
    assert.equal(complete.status, 303);
    assert.equal(new URL(complete.headers.get("location")).pathname, denied ? "/sign-in" : "/");
    assert.equal(
        user.app.has("aviate-analytics-session"),
        !denied,
        "Only assigned roles create sessions",
    );
    if (!denied) {
        assert.match(
            complete.headers
                .getSetCookie()
                .find((cookie) => cookie.startsWith("aviate-analytics-session=")),
            /HttpOnly/i,
        );
    }
}

try {
    assert.equal((await browser(app, new Map())).status, 307);
    assert.equal(
        (
            await browser(new URL("/api/analytics", app), new Map(), {
                headers: { "X-Analytics-Role": "admin", "X-Analytics-Management": "unused" },
            })
        ).status,
        401,
    );
    assert.equal(
        (
            await browser(
                new URL("/api/auth/login", app),
                new Map(),
                postForm("https://example.test", {}),
            )
        ).status,
        403,
    );

    for (const role of ["staff", "management", "admin", null]) {
        const user = await fixture(role);
        await signIn(user, { denied: !role });
        const session = await browser(new URL("/api/auth/session", app), user.app);
        assert.deepEqual((await session.json()).account?.roles ?? [], role ? [role] : []);
        if (!role) {
            continue;
        }
        const analytics = await browser(new URL("/api/analytics", app), user.app, {
            headers: { "X-Analytics-Role": "admin" },
        });
        assert.equal(analytics.status, 200);
        const data = await analytics.json();
        assert.equal("archiveDates" in data, role !== "staff");
        if (data.reporting) {
            assert.equal(Boolean(data.reporting.staff), role !== "staff");
        }
        if (data.archiveDates?.[0]) {
            const archived = await browser(
                new URL("/api/analytics?snapshot=" + data.archiveDates[0], app),
                user.app,
            );
            assert.equal(archived.status, 200);
            assert.ok((await archived.json()).reporting.staff);
        }
        const adminPage = await browser(new URL("/admin", app), user.app);
        assert.equal(adminPage.status, role === "admin" ? 200 : 404);
        if (role === "staff") {
            assert.equal(
                (await browser(new URL("/api/analytics?snapshot=2026-12-29", app), user.app))
                    .status,
                403,
            );
            assert.equal((await admin(`/users/${user.id}/logout`, "POST")).status, 204);
            assert.equal(
                (await browser(new URL("/api/analytics", app), user.app)).status,
                401,
                "Provider back-channel logout must revoke the session",
            );
            user.app.clear();
            user.provider.clear();
            await signIn(user, { verifyEnrolled: true });
        }
        const signout = await browser(
            new URL("/api/auth/logout", app),
            user.app,
            postForm(app.origin, {}),
        );
        assert.equal(signout.status, 303);
        assert.equal(new URL(signout.headers.get("location")).origin, issuer.origin);
        assert.equal((await browser(new URL("/api/analytics", app), user.app)).status, 401);
    }

    console.log(
        "Verified Keycloak MFA, role boundaries, spoofed-header denial, and local and back-channel logout.",
    );
} finally {
    if (fixtureIds.length) {
        operator = await adminToken();
        for (const id of fixtureIds) {
            const removed = await admin(`/users/${id}`, "DELETE");
            assert.ok([204, 404].includes(removed.status), "Remove the disposable Keycloak user");
        }

        // Delete only sessions and identities created by this fixture from the local Analytics database.
        const ids = fixtureIds.map((id) => `'${id}'`).join(",");
        const sql = `BEGIN;
          DELETE FROM auth_sessions USING app_users WHERE auth_sessions.user_id = app_users.id AND app_users.subject IN (${ids});
          DELETE FROM app_users WHERE subject IN (${ids}) AND email LIKE 'analytics-e2e-%@example.test';
          COMMIT;`;
        const result = spawnSync(
            "docker",
            [
                "compose",
                "exec",
                "-T",
                "postgres",
                "psql",
                "-X",
                "-q",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                "analytics",
                "-d",
                "analytics",
            ],
            { cwd: root, input: sql, stdio: ["pipe", "ignore", "ignore"] },
        );
        assert.equal(result.status, 0, "Clean up only disposable Analytics identities");
    }
}
