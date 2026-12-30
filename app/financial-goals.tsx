"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import {
    CartesianGrid,
    Legend,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import type { FinancialGoal } from "../server/financial-goals";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compactDollars = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
});
const percentage = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const money = (cents: number) => dollars.format(cents / 100);

function monthlyProgress({ year, actual, targetCents }: FinancialGoal) {
    const totals = new Map(actual?.monthly.map((row) => [row.month, row.orderValue]));
    let cumulative = 0;
    return months.map((month, index) => {
        const key = year + "-" + String(index + 1).padStart(2, "0");
        cumulative += totals.get(key) ?? 0;
        return {
            month,
            orderValue: actual && key <= actual.through.slice(0, 7) ? cumulative : null,
            pace: targetCents === null ? null : Math.round((targetCents * (index + 1)) / 12),
        };
    });
}

export default function FinancialGoals() {
    const [selectedYear, setSelectedYear] = useState<number>();
    const [goal, setGoal] = useState<FinancialGoal | null>(null);
    const [target, setTarget] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [revision, setRevision] = useState(0);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            try {
                const query = selectedYear === undefined ? "" : "?year=" + selectedYear;
                const response = await fetch("/api/financial-goals" + query, {
                    signal: controller.signal,
                });
                if (!response.ok) {
                    throw new Error();
                }
                const result = (await response.json()) as FinancialGoal;
                if (controller.signal.aborted) {
                    return;
                }
                setGoal(result);
                setTarget(result.targetCents === null ? "" : (result.targetCents / 100).toFixed(2));
            } catch {
                if (!controller.signal.aborted) {
                    setError("Could not load the financial goal.");
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        }
        void load();
        return () => controller.abort();
    }, [selectedYear, revision]);

    function refresh(year: number | undefined) {
        setLoading(true);
        setError("");
        setNotice("");
        setSelectedYear(year);
        setRevision((value) => value + 1);
    }

    async function save(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!goal) {
            return;
        }
        const value = target.trim();
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) {
            setError("Enter a positive dollar amount with up to two decimal places.");
            return;
        }
        const [whole, fraction = ""] = value.replaceAll(",", "").split(".");
        const targetCents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
        if (!Number.isSafeInteger(targetCents) || targetCents <= 0) {
            setError("Enter a positive dollar amount.");
            return;
        }

        setError("");
        setNotice("");
        setSaving(true);
        try {
            const response = await fetch("/api/financial-goals", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ year: goal.year, targetCents }),
            });
            if (!response.ok) {
                const result = (await response.json().catch(() => null)) as {
                    error?: string;
                } | null;
                throw new Error(result?.error ?? "Could not save the financial goal.");
            }
            const saved = (await response.json()) as { targetCents: number };
            setGoal({ ...goal, targetCents: saved.targetCents });
            setNotice(`${goal.year} goal saved.`);
        } catch (failure) {
            setError(
                failure instanceof Error ? failure.message : "Could not save the financial goal.",
            );
        } finally {
            setSaving(false);
        }
    }

    const annualTarget = goal?.targetCents ?? null;
    const actual = goal?.actual ?? null;
    const progress = actual && annualTarget !== null ? actual.orderValue / annualTarget : null;
    const locked = loading || saving;
    const selectedGoalLoaded = selectedYear === undefined || selectedYear === goal?.year;

    return (
        <main>
            <div className="page-head">
                <div>
                    <h1>Financial goals</h1>
                    <p>Set an annual company target for confirmed pretax order value.</p>
                </div>
                <button
                    className="secondary"
                    type="button"
                    disabled={locked}
                    onClick={() => refresh(selectedYear ?? goal?.year)}
                >
                    Refresh progress
                </button>
            </div>

            {error && (
                <div className="notice" role="alert">
                    {error}
                </div>
            )}
            {loading && <p role="status">Loading financial goals…</p>}

            {goal && (
                <>
                    <form className="report-periods financial-goal-form" onSubmit={save}>
                        <label>
                            Goal year
                            <select
                                value={selectedYear ?? goal.year}
                                disabled={locked}
                                onChange={(event) => refresh(Number(event.target.value))}
                            >
                                {goal.years.map((year) => (
                                    <option key={year} value={year}>
                                        {year}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Annual target (USD)
                            <input
                                type="text"
                                inputMode="decimal"
                                value={target}
                                required
                                disabled={locked || !selectedGoalLoaded}
                                onChange={(event) => {
                                    setTarget(event.target.value);
                                    setNotice("");
                                }}
                            />
                        </label>
                        <button
                            type="submit"
                            className="primary"
                            disabled={locked || !selectedGoalLoaded}
                        >
                            {saving ? "Saving…" : "Save target"}
                        </button>
                        {notice && <span role="status">{notice}</span>}
                    </form>

                    {!loading && selectedGoalLoaded && (
                        <>
                            <div className="metrics">
                                <div className="metric">
                                    <p>Annual target</p>
                                    <strong>
                                        {annualTarget === null ? "—" : money(annualTarget)}
                                    </strong>
                                </div>
                                <div className="metric">
                                    <p>Confirmed pretax order value</p>
                                    <strong>{actual ? money(actual.orderValue) : "—"}</strong>
                                    {actual && (
                                        <small>Purchase dates through {actual.through}</small>
                                    )}
                                </div>
                                <div className="metric">
                                    <p>Goal achieved</p>
                                    <strong>
                                        {progress === null ? "—" : percentage.format(progress)}
                                    </strong>
                                </div>
                                <div className="metric">
                                    <p>Remaining to goal</p>
                                    <strong>
                                        {actual && annualTarget !== null
                                            ? money(Math.max(0, annualTarget - actual.orderValue))
                                            : "—"}
                                    </strong>
                                </div>
                            </div>

                            {goal.status === "upcoming" && (
                                <p>Tracking starts January 1, {goal.year}.</p>
                            )}
                            {goal.status === "unavailable" && (
                                <div className="notice" role="status">
                                    Confirmed order values are unavailable for this report.
                                </div>
                            )}
                            {actual && actual.missingValues > 0 && (
                                <div className="notice" role="status">
                                    {actual.missingValues} confirmed{" "}
                                    {actual.missingValues === 1 ? "purchase is" : "purchases are"}{" "}
                                    missing a pretax amount and contribute no dollars to progress.
                                </div>
                            )}

                            {(annualTarget !== null || actual) && (
                                <section
                                    className="card"
                                    aria-labelledby="financial-progress-heading"
                                >
                                    <div className="card-heading">
                                        <div>
                                            <h2 id="financial-progress-heading">
                                                {goal.year} cumulative order value
                                            </h2>
                                            <p>
                                                Monthly pace divides the annual target into 12 equal
                                                steps.
                                                {actual &&
                                                    " QuoteWerks snapshot " +
                                                        actual.importedAt.slice(0, 10) +
                                                        "."}
                                            </p>
                                        </div>
                                    </div>
                                    <ResponsiveContainer width="100%" height={320}>
                                        <LineChart data={monthlyProgress(goal)} accessibilityLayer>
                                            <CartesianGrid vertical={false} stroke="var(--line)" />
                                            <XAxis
                                                dataKey="month"
                                                tick={{ fill: "var(--muted)" }}
                                            />
                                            <YAxis
                                                width={72}
                                                tick={{ fill: "var(--muted)" }}
                                                tickFormatter={(value: number) =>
                                                    compactDollars.format(value / 100)
                                                }
                                            />
                                            <Tooltip
                                                formatter={(value) =>
                                                    typeof value === "number" ? money(value) : "—"
                                                }
                                                contentStyle={{
                                                    background: "var(--surface)",
                                                    borderColor: "var(--line)",
                                                }}
                                                labelStyle={{ color: "var(--ink)" }}
                                            />
                                            <Legend />
                                            {actual && (
                                                <Line
                                                    dataKey="orderValue"
                                                    name="Confirmed order value"
                                                    stroke="var(--won)"
                                                    strokeWidth={3}
                                                    dot={{ r: 3 }}
                                                    isAnimationActive={false}
                                                />
                                            )}
                                            {annualTarget !== null && (
                                                <Line
                                                    dataKey="pace"
                                                    name="Monthly target pace"
                                                    stroke="var(--accent)"
                                                    strokeWidth={2}
                                                    strokeDasharray="6 4"
                                                    dot={false}
                                                    isAnimationActive={false}
                                                />
                                            )}
                                        </LineChart>
                                    </ResponsiveContainer>
                                </section>
                            )}
                        </>
                    )}
                </>
            )}
        </main>
    );
}
