"use client";

import { useEffect, useState } from "react";
import type { ImportSource } from "../server/source-imports";

type Status = {
    enabled: ImportSource[];
    jobs: {
        source: ImportSource;
        state: "queued" | "running" | "succeeded" | "failed";
        finished_at: string | null;
    }[];
};

const names = { quotewerks: "QuoteWerks", tracker: "Tracker" };
const labels = {
    queued: "Queued",
    running: "Importing",
    succeeded: "Completed",
    failed: "Failed. The last successful snapshot is still available if one exists.",
};

export default function SourceImportControls() {
    const [status, setStatus] = useState<Status | null>(null);
    const [sending, setSending] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [requestError, setRequestError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        async function check() {
            try {
                const response = await fetch("/api/imports", { signal: controller.signal });
                if (!response.ok) {
                    throw new Error();
                }
                const info = (await response.json()) as Status;
                if (!controller.signal.aborted) {
                    setStatus(info);
                    setLoadError("");
                }
            } catch {
                if (!controller.signal.aborted) {
                    setLoadError("Import status is unavailable.");
                }
            }
        }
        void check();
        const timer = window.setInterval(() => void check(), 5000);
        return () => {
            window.clearInterval(timer);
            controller.abort();
        };
    }, []);

    async function startImports() {
        setSending(true);
        setRequestError("");
        try {
            const response = await fetch("/api/imports", { method: "POST" });
            if (!response.ok) {
                throw new Error();
            }
            setStatus((await response.json()) as Status);
        } catch {
            setRequestError("The import request could not be submitted.");
        } finally {
            setSending(false);
        }
    }

    const active = status?.jobs.some(
        ({ source, state }) =>
            status.enabled.includes(source) && (state === "queued" || state === "running"),
    );

    return (
        <section className="card table-card">
            <div className="table-filters">
                <h2>Source imports</h2>
                <button
                    className="primary"
                    disabled={!status || sending || active}
                    onClick={() => void startImports()}
                >
                    Import now
                </button>
            </div>
            <div role="status">
                {(loadError || requestError) && <p>{requestError || loadError}</p>}
                {status &&
                    (Object.keys(names) as ImportSource[]).map((source) => {
                        const job = status.jobs.find((entry) => entry.source === source);
                        return (
                            <p key={source}>
                                <strong>{names[source]}</strong>{" "}
                                {!status.enabled.includes(source)
                                    ? "Agent setup required"
                                    : job
                                      ? labels[job.state]
                                      : "Ready"}
                                {job?.finished_at &&
                                    " · " + new Date(job.finished_at).toLocaleString()}
                            </p>
                        );
                    })}
            </div>
        </section>
    );
}
