import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
    title: "Aviate Analytics",
    description: "Internal sales and contracting intelligence for Aviate Enterprises, Inc.",
};
// Resolve the saved preference before first paint, without requiring a network request.
const themeScript = `(function(){try{var saved=localStorage.getItem('aviate-analytics-theme');document.documentElement.dataset.theme=saved==='light'||saved==='dark'?saved:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){document.documentElement.dataset.theme=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}})()`;
export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <script
                    id="aviate-analytics-theme-init"
                    dangerouslySetInnerHTML={{ __html: themeScript }}
                />
            </head>
            <body>{children}</body>
        </html>
    );
}
