import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPermission } from "../../server/auth/roles";
import { currentAccount } from "../../server/auth/session";
import { authSettings } from "../../server/auth/settings";
import AuthPanel from "../auth-panel";

export default async function AccountPage() {
    const account = await currentAccount();
    if (!account || !hasPermission(account.roles, "analytics:read")) {
        redirect("/sign-in?returnTo=/account");
    }
    const settings = authSettings();

    return (
        <AuthPanel title="Your account">
            <p>
                {account.user.name} · {account.user.email}
            </p>
            <p>Analytics roles · {account.roles.join(", ")}</p>
            <div className="table-filters">
                <Link className="secondary account-link" href="/">
                    Dashboard
                </Link>
                {hasPermission(account.roles, "admin:read") && (
                    <Link className="secondary account-link" href="/admin">
                        Administration
                    </Link>
                )}
                {settings && (
                    <a className="secondary account-link" href={settings.issuer + "/account/"}>
                        Manage security settings
                    </a>
                )}
                <form action="/api/auth/logout" method="post">
                    <button type="submit" className="primary">
                        Sign out
                    </button>
                </form>
            </div>
        </AuthPanel>
    );
}
