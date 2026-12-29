import { redirect } from "next/navigation";
import { currentAccount } from "../server/auth/session";
import { hasPermission } from "../server/auth/roles";
import AnalyticsClient from "./analytics-client";

export default async function DashboardPage() {
    const account = await currentAccount();
    if (!account || !hasPermission(account.roles, "analytics:read")) {
        redirect("/sign-in");
    }
    return <AnalyticsClient />;
}
