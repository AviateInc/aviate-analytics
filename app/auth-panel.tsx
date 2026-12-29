import Image from "next/image";
import type { ReactNode } from "react";
import ThemeToggle from "./theme-toggle";

export default function AuthPanel({ title, children }: { title: string; children: ReactNode }) {
    return (
        <main className="auth-page">
            <section className="card auth-panel" aria-labelledby="auth-title">
                <div className="auth-brand">
                    <Image src="/aviate-gold.png" alt="Aviate Analytics" width={112} height={74} />
                    <ThemeToggle />
                </div>
                <h1 id="auth-title">{title}</h1>
                {children}
            </section>
        </main>
    );
}
