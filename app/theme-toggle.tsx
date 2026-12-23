"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

const storageKey = "aviate-analytics-theme";
const changeEvent = "aviate-analytics-theme-change";
type Theme = "light" | "dark";

function current(): Theme {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function subscribe(callback: () => void) {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function systemChange() {
        try {
            const selected = localStorage.getItem(storageKey);
            if (selected === "dark" || selected === "light") {
                return;
            }
        } catch {
            /* honor the system when storage is unavailable */
        }
        document.documentElement.dataset.theme = media.matches ? "dark" : "light";
        callback();
    }
    function storageChange(event: StorageEvent) {
        if (event.key !== storageKey && event.key !== null) {
            return;
        }
        document.documentElement.dataset.theme =
            event.newValue === "dark" || event.newValue === "light"
                ? event.newValue
                : media.matches
                  ? "dark"
                  : "light";
        callback();
    }
    window.addEventListener(changeEvent, callback);
    window.addEventListener("storage", storageChange);
    media.addEventListener("change", systemChange);
    return () => {
        window.removeEventListener(changeEvent, callback);
        window.removeEventListener("storage", storageChange);
        media.removeEventListener("change", systemChange);
    };
}

export default function ThemeToggle() {
    const theme = useSyncExternalStore(subscribe, current, (): Theme => "light");
    const target = theme === "dark" ? "light" : "dark";
    const label = `Switch to ${target} mode`;
    return (
        <button
            type="button"
            className="icon-button theme-toggle"
            aria-label={label}
            title={label}
            onClick={() => {
                document.documentElement.dataset.theme = target;
                try {
                    localStorage.setItem(storageKey, target);
                } catch {
                    /* selection still applies to this page */
                }
                window.dispatchEvent(new Event(changeEvent));
            }}
        >
            {theme === "dark" ? (
                <Sun size={18} aria-hidden="true" />
            ) : (
                <Moon size={18} aria-hidden="true" />
            )}
        </button>
    );
}
