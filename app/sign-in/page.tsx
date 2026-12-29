import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authSettings, safeReturnTo } from "../../server/auth/settings";
import AuthPanel from "../auth-panel";
import SignInForm from "./sign-in-form";

export default async function SignInPage({
    searchParams,
}: {
    searchParams: Promise<{ returnTo?: string; error?: string }>;
}) {
    const requestHeaders = await headers();
    const query = await searchParams;
    const returnTo = safeReturnTo(query.returnTo);
    const settings = authSettings();
    if (settings && requestHeaders.get("host") !== new URL(settings.origin).host) {
        const canonical = new URL("/sign-in", settings.origin);
        canonical.searchParams.set("returnTo", returnTo);
        redirect(canonical.href);
    }

    const error =
        query.error === "role"
            ? "Your account needs an Aviate Analytics role. Contact your administrator."
            : query.error === "signin_failed"
              ? "Sign-in could not be completed. Try again."
              : query.error === "unavailable" || !settings
                ? "Sign-in is currently unavailable."
                : null;

    return (
        <AuthPanel title="Sign in to Aviate Analytics">
            <p>Use your work account and a six-digit code from Microsoft Authenticator.</p>
            {error && (
                <p className="notice" role="alert">
                    {error}
                </p>
            )}
            {settings && <SignInForm returnTo={returnTo} />}
        </AuthPanel>
    );
}
