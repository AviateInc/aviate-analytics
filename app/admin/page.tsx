import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { pool } from "../../db/client";
import { hasPermission } from "../../server/auth/roles";
import { currentAccount } from "../../server/auth/session";
import { authSettings, idleLifetimeSeconds } from "../../server/auth/settings";
import ThemeToggle from "../theme-toggle";

export default async function AdministrationPage() {
    const account = await currentAccount();
    if (!account) {
        redirect("/sign-in?returnTo=/admin");
    }
    if (!hasPermission(account.roles, "admin:read")) {
        notFound();
    }

    const settings = authSettings();
    const keycloakConsole = new URL(
        "/admin/aviate-analytics/console/#/aviate-analytics/users",
        settings?.issuer,
    );

    const { rows } = await pool.query<{
        id: string;
        email: string;
        display_name: string;
        active_sessions: number;
        disabled_at: Date | null;
    }>(
        `SELECT u.id, u.email, u.display_name, u.disabled_at,
             count(s.token_hash)::int AS active_sessions
         FROM app_users u
         LEFT JOIN auth_sessions s ON s.user_id = u.id AND s.expires_at > now()
             AND s.last_seen_at >= now() - make_interval(secs => $1)
             AND u.disabled_at IS NULL
         WHERE u.issuer = $2
         GROUP BY u.id ORDER BY u.display_name, u.email, u.id LIMIT 101`,
        [idleLifetimeSeconds, settings?.issuer],
    );

    return (
        <main>
            <div className="auth-brand">
                <Image src="/aviate-gold.png" alt="Aviate Analytics" width={112} height={74} />
                <ThemeToggle />
            </div>
            <div className="page-head">
                <div>
                    <h1>Administration</h1>
                    <p>
                        Accounts that have signed in to Analytics. Manage role assignments and MFA
                        recovery in Keycloak.
                    </p>
                </div>
                <Link className="secondary account-link" href="/account">
                    Account
                </Link>
            </div>
            <section className="card table-card">
                <h2>User management</h2>
                <p>
                    Create accounts, assign Staff, Management, or Admin, and manage MFA recovery
                    with your authorized Keycloak operator account.
                </p>
                <a className="secondary account-link" href={keycloakConsole.href}>
                    Manage users in Keycloak
                </a>
            </section>
            <section className="card table-card">
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Email</th>
                                <th>Local status</th>
                                <th>Active sessions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.slice(0, 100).map((row) => (
                                <tr key={row.id}>
                                    <th scope="row">{row.display_name}</th>
                                    <td>{row.email}</td>
                                    <td>{row.disabled_at ? "Disabled" : "Enabled"}</td>
                                    <td>{row.active_sessions}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {rows.length > 100 && <p>Showing the first 100 accounts.</p>}
            </section>
        </main>
    );
}
