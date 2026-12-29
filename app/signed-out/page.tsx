import Link from "next/link";
import AuthPanel from "../auth-panel";

export default async function SignedOutPage({
    searchParams,
}: {
    searchParams: Promise<{ provider?: string }>;
}) {
    const { provider } = await searchParams;
    return (
        <AuthPanel title="Signed out of Aviate Analytics">
            {provider === "unavailable" && (
                <p role="status">Sign-out from Keycloak could not be confirmed.</p>
            )}
            <Link className="secondary account-link" href="/sign-in">
                Sign in
            </Link>
        </AuthPanel>
    );
}
