"use client";

import { useRef } from "react";

export default function SignInForm({ returnTo }: { returnTo: string }) {
    const theme = useRef<HTMLInputElement>(null);
    return (
        <form
            action="/api/auth/login"
            method="post"
            onSubmit={() => {
                if (theme.current) {
                    theme.current.value = document.documentElement.dataset.theme ?? "light";
                }
            }}
        >
            <input type="hidden" name="returnTo" value={returnTo} />
            <input type="hidden" name="theme" ref={theme} />
            <button className="primary" type="submit">
                Continue to Keycloak
            </button>
        </form>
    );
}
