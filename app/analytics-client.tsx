"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
    Activity,
    ArrowDownToLine,
    BarChart3,
    CalendarDays,
    ChevronDown,
    CircleHelp,
    Database,
    LayoutDashboard,
    ListFilter,
    RefreshCw,
    Search,
    Users,
    Wallet,
} from "lucide-react";
import { statuses as allStatuses, type Analytics, type Status } from "../server/analytics";
import type { AviateReport } from "../server/aviate-reporting";
import AviateDashboard from "./aviate-dashboard";
import { downloadCsv } from "./csv";
import { basicQuotesCsv } from "./dashboard-csv";
import ThemeToggle from "./theme-toggle";

const currency = (c: number) =>
    new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
    }).format(c / 100);
const percent = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);

const links = [
    { label: "Overview", icon: LayoutDashboard },
    { label: "Quotes", icon: ListFilter },
    { label: "Specialists", icon: Users },
    { label: "Data source", icon: Database },
];

const labels = {
    won: "Won",
    lost: "Lost",
    open: "Outstanding",
    passed: "Passed",
    unclassified: "Unclassified",
};

const pageSize = 100;
const initial = { from: "", to: "" };
const year = new Date().getFullYear();

export default function AnalyticsClient() {
    const [view, setView] = useState("Overview");
    const [range, setRange] = useState(initial);
    const [filter, setFilter] = useState<typeof initial | null>(null);
    const [data, setData] = useState<
        (Analytics & { reporting?: AviateReport; archiveDates?: string[] }) | null
    >(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [refresh, setRefresh] = useState(0);
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState<Status | "all">("all");
    const [visibleRows, setVisibleRows] = useState(pageSize);
    const live = data?.mode === "quotewerks";
    const statuses = live ? allStatuses : allStatuses.filter((s) => s !== "unclassified");
    const statusLabels = { ...labels, passed: live ? "Passed / withdrawn" : labels.passed };

    useEffect(() => {
        const controller = new AbortController();
        const query = filter ? `?${new URLSearchParams(filter)}` : "";

        fetch(`/api/analytics${query}`, { signal: controller.signal })
            .then(async (r) => {
                if (r.status === 401) {
                    window.location.replace(new URL("/sign-in", window.location.origin));
                }
                if (!r.ok) {
                    throw new Error((await r.json()).error ?? "Could not load analytics");
                }
                return r.json() as Promise<
                    Analytics & { reporting?: AviateReport; archiveDates?: string[] }
                >;
            })
            .then((result) => {
                if (!controller.signal.aborted) {
                    setData(result);
                    if (!filter) {
                        setRange({ from: result.from, to: result.to });
                    }
                }
            })
            .catch((e) => {
                if (!controller.signal.aborted) {
                    setError(e.message);
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });
        return () => controller.abort();
    }, [filter, refresh]);

    function refreshAnalytics() {
        setLoading(true);
        setError("");
        setRefresh((version) => version + 1);
    }

    const quotes = useMemo(
        () =>
            data?.quotes.filter(
                (q) =>
                    (status === "all" || q.status === status) &&
                    `${q.quoteNo} ${q.customer} ${q.specialist} ${q.sourceStatus ?? ""}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
            ) ?? [],
        [data, search, status],
    );

    const max = Math.max(
        1,
        ...(data?.trend.map((m) => statuses.reduce((n, s) => n + m[s], 0)) ?? []),
    );

    function exportCsv() {
        const file = basicQuotesCsv(quotes, live);
        downloadCsv(file.filename, file.header, file.rows);
    }

    if (data?.reporting) {
        return (
            <AviateDashboard
                initial={data.reporting}
                initialArchiveDates={data.archiveDates ?? []}
            />
        );
    }

    return (
        <div className="shell">
            <aside className="sidebar">
                <div className="brand">
                    <Image
                        src="/aviate-gold.png"
                        alt="Aviate"
                        width={185}
                        height={122}
                        unoptimized
                    />
                    <span>
                        ANALYTICS<small>AVIATE ENTERPRISES, INC.</small>
                    </span>
                </div>

                <div className="nav-label">WORKSPACE</div>

                <nav aria-label="Main navigation">
                    {links
                        .filter(({ label }) => label !== "Specialists" || data?.specialists.length)
                        .map(({ label, icon: Icon }) => (
                            <button
                                key={label}
                                className={view === label ? "nav active" : "nav"}
                                aria-current={view === label ? "page" : undefined}
                                onClick={() => setView(label)}
                            >
                                <Icon size={19} />
                                {label}
                            </button>
                        ))}
                </nav>

                <div className="side-bottom">
                    <div className="side-source">
                        <span className="source-icon">
                            <Database size={18} />
                        </span>

                        <div>
                            <strong>QuoteWerks Desktop</strong>
                            <small>
                                <i />{" "}
                                {live
                                    ? "Imported snapshot"
                                    : data
                                      ? "Demo data"
                                      : "Checking data source"}
                            </small>
                        </div>
                    </div>
                    <p>Internal analytics platform</p>
                </div>
            </aside>

            <div className="workspace">
                <header className="topbar">
                    <div>
                        <span>Contracting intelligence</span>
                        <span className="breadcrumb"> / {view}</span>
                    </div>

                    <div className="top-actions">
                        <span className="demo-badge">
                            <i />{" "}
                            {live ? "QuoteWerks data" : data ? "Demo environment" : "Analytics"}
                        </span>
                        <Link className="secondary account-link" href="/account">
                            Account
                        </Link>
                        <ThemeToggle />

                        <button
                            className="icon-button"
                            aria-label="Refresh analytics"
                            onClick={refreshAnalytics}
                            disabled={loading}
                        >
                            <RefreshCw size={18} />
                        </button>
                    </div>
                </header>

                <main>
                    <div className="page-head">
                        <div>
                            <h1>
                                {view === "Overview"
                                    ? "Performance overview"
                                    : view === "Quotes"
                                      ? "Quote register"
                                      : view === "Specialists"
                                        ? "Contracting specialists"
                                        : "Integration status"}
                            </h1>
                            <p>
                                {view === "Overview"
                                    ? "Monitor quoting activity, outcomes and awarded value."
                                    : view === "Quotes"
                                      ? "Review quote cohorts and their outcomes."
                                      : view === "Specialists"
                                        ? "Compare quoting activity and decided outcomes by specialist."
                                        : "Review the source and how outcomes are classified."}
                            </p>
                        </div>

                        {view !== "Data source" && (
                            <form
                                className="date-form"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    setFilter({ ...range });
                                    setVisibleRows(pageSize);
                                    refreshAnalytics();
                                }}
                            >
                                <CalendarDays size={17} />
                                <label>
                                    <span>From</span>
                                    <input
                                        type="date"
                                        value={range.from}
                                        max={range.to}
                                        onChange={(e) =>
                                            setRange((r) => ({ ...r, from: e.target.value }))
                                        }
                                        required
                                    />
                                </label>

                                <label>
                                    <span>To</span>
                                    <input
                                        type="date"
                                        value={range.to}
                                        min={range.from}
                                        onChange={(e) =>
                                            setRange((r) => ({ ...r, to: e.target.value }))
                                        }
                                        required
                                    />
                                </label>

                                <button className="primary" type="submit">
                                    Apply
                                </button>
                            </form>
                        )}
                    </div>

                    {data && (
                        <div className="notice">
                            <CircleHelp size={18} />
                            <span>
                                {live ? (
                                    <>
                                        <strong>Imported QuoteWerks snapshot.</strong> Latest
                                        tracked quote cohort{" "}
                                        {data.availableThrough ?? "unavailable"}. Outcomes reflect
                                        the imported snapshot.
                                    </>
                                ) : (
                                    <>
                                        <strong>Sample data.</strong> Figures and specialist names
                                        are illustrative.
                                    </>
                                )}
                            </span>
                        </div>
                    )}

                    {view === "Data source" ? (
                        <section className="card source-page">
                            <div className="card-heading">
                                <div>
                                    <h2>Analytics data source</h2>
                                    <p>
                                        {live
                                            ? "QuoteWerks Desktop snapshot in PostgreSQL"
                                            : "Analytics source status"}
                                    </p>
                                </div>
                            </div>

                            <p role="status">
                                {loading
                                    ? "Checking..."
                                    : error
                                      ? error
                                      : live
                                        ? "QuoteWerks snapshot available"
                                        : "Demo API available"}
                            </p>
                            {live && (
                                <dl>
                                    <dt>Quote cohort</dt>
                                    <dd>
                                        One record per revision chain. The earliest quote date sets
                                        the cohort. The latest active revision supplies the owner,
                                        status and value.
                                    </dd>
                                    <dt>Won</dt>
                                    <dd>
                                        Explicit Won status or a later active order tied to exactly
                                        one quote chain by project number.
                                    </dd>
                                    <dt>Lost</dt>
                                    <dd>Lost or Dead.</dd>
                                    <dt>Passed / withdrawn</dt>
                                    <dd>Passed, No Bid, Cancelled or Voided.</dd>
                                    <dt>Outstanding</dt>
                                    <dd>
                                        Open, Submitted or Quoted with no qualifying linked order.
                                    </dd>
                                    <dt>Unclassified</dt>
                                    <dd>
                                        Other statuses and uncertain order links stay outside win
                                        rate and open pipeline.
                                    </dd>
                                    <dt>Awarded quote value</dt>
                                    <dd>
                                        The quote total for won opportunities in USD. Win rate
                                        divides wins by wins plus losses.
                                    </dd>
                                </dl>
                            )}

                            <button
                                className="secondary"
                                onClick={refreshAnalytics}
                                disabled={loading}
                            >
                                Refresh analytics
                            </button>
                        </section>
                    ) : loading ? (
                        <div className="empty" role="status">
                            <Activity size={25} /> Loading analytics…
                        </div>
                    ) : error ? (
                        <div className="empty" role="alert">
                            <Database size={28} />
                            <h2>Analytics unavailable</h2>
                            <p>{error}. Start the local Docker Compose services, then refresh.</p>
                            <button className="primary" onClick={refreshAnalytics}>
                                Try again
                            </button>
                        </div>
                    ) : (
                        data && (
                            <>
                                {view === "Overview" && (
                                    <>
                                        <div className="metrics">
                                            {[
                                                {
                                                    label: live
                                                        ? "Quotes tracked"
                                                        : "Quotes submitted",
                                                    value: String(
                                                        live
                                                            ? data.summary.total
                                                            : data.summary.submitted,
                                                    ),
                                                    detail: live
                                                        ? "One per revision chain"
                                                        : "Excludes passed opportunities",
                                                    icon: ListFilter,
                                                },
                                                {
                                                    label: live
                                                        ? "Awarded quote value"
                                                        : "Awarded value",
                                                    value: currency(data.summary.awarded),
                                                    detail: `${data.summary.counts.won} won opportunities`,
                                                    icon: Wallet,
                                                },
                                                {
                                                    label: "Win rate",
                                                    value: percent(data.summary.winRate),
                                                    detail: "Wins ÷ decided opportunities",
                                                    icon: BarChart3,
                                                },
                                                {
                                                    label: "Open pipeline",
                                                    value: currency(data.summary.pipeline),
                                                    detail: `${data.summary.counts.open} outstanding quotes`,
                                                    icon: Activity,
                                                },
                                            ].map(({ label, value, detail, icon: Icon }) => (
                                                <section className="metric" key={label}>
                                                    <div>
                                                        <p>{label}</p>
                                                        <Icon size={18} />
                                                    </div>
                                                    <strong>{value}</strong>
                                                    <small>{detail}</small>
                                                </section>
                                            ))}
                                        </div>

                                        <div className="visual-grid">
                                            <section className="card">
                                                <div className="card-heading">
                                                    <div>
                                                        <h2>Quote activity</h2>
                                                        <p>Monthly outcomes by quote date</p>
                                                    </div>
                                                    <span className="mini-label">Count</span>
                                                </div>

                                                <div
                                                    className="chart"
                                                    role="img"
                                                    aria-label="Monthly quote outcomes"
                                                >
                                                    <div className="axis">
                                                        <span>{max}</span>
                                                        <span>{Math.round(max / 2)}</span>
                                                        <span>0</span>
                                                    </div>

                                                    <div className="bars">
                                                        {data.trend.map((m) => (
                                                            <div className="bar-col" key={m.month}>
                                                                <div className="bar-space">
                                                                    <div
                                                                        className="bar"
                                                                        style={{
                                                                            height: `${(statuses.reduce((n, s) => n + m[s], 0) / max) * 100}%`,
                                                                        }}
                                                                    >
                                                                        {statuses.map((s) => (
                                                                            <div
                                                                                className={`segment ${s}`}
                                                                                key={s}
                                                                                style={{
                                                                                    flex: m[s],
                                                                                }}
                                                                                title={`${statusLabels[s]}: ${m[s]}`}
                                                                            />
                                                                        ))}
                                                                    </div>
                                                                </div>

                                                                <span>
                                                                    {new Date(
                                                                        `${m.month}-02`,
                                                                    ).toLocaleDateString("en-US", {
                                                                        month: "short",
                                                                        year: "2-digit",
                                                                        timeZone: "UTC",
                                                                    })}
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>

                                                <div className="legend">
                                                    {statuses.map((s) => (
                                                        <span key={s}>
                                                            <i className={s} />
                                                            {statusLabels[s]}
                                                        </span>
                                                    ))}
                                                </div>
                                            </section>

                                            <section className="card">
                                                <div className="card-heading">
                                                    <div>
                                                        <h2>Opportunity outcomes</h2>
                                                        <p>Selected quote-date range</p>
                                                    </div>
                                                    <ChevronDown size={17} />
                                                </div>

                                                <div className="outcome-total">
                                                    <strong>{data.summary.total}</strong>
                                                    <span>Total opportunities</span>
                                                </div>

                                                <div className="outcome-strip">
                                                    {statuses.map((s) => (
                                                        <span
                                                            key={s}
                                                            className={s}
                                                            style={{ flex: data.summary.counts[s] }}
                                                        />
                                                    ))}
                                                </div>

                                                <div className="outcome-list">
                                                    {statuses.map((s) => (
                                                        <div key={s}>
                                                            <span>
                                                                <i className={s} />
                                                                {statusLabels[s]}
                                                            </span>
                                                            <strong>
                                                                {data.summary.counts[s]}
                                                            </strong>
                                                        </div>
                                                    ))}
                                                </div>
                                            </section>
                                        </div>
                                    </>
                                )}

                                {(view === "Overview" || view === "Specialists") && (
                                    <section className="card table-card">
                                        <div className="card-heading">
                                            <div>
                                                <h2>Specialist performance</h2>
                                                <p>Quote-date cohort by assigned specialist</p>
                                            </div>

                                            {view === "Overview" && (
                                                <button
                                                    className="secondary"
                                                    onClick={() => setView("Specialists")}
                                                >
                                                    View specialists
                                                </button>
                                            )}
                                        </div>

                                        <div className="table-scroll">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Specialist</th>
                                                        <th>{live ? "Tracked" : "Submitted"}</th>
                                                        <th>Won</th>
                                                        <th>Lost</th>
                                                        <th>Passed</th>
                                                        <th>Win rate</th>
                                                        <th>
                                                            {live
                                                                ? "Awarded quote value"
                                                                : "Awarded value"}
                                                        </th>
                                                        <th>Open pipeline</th>
                                                    </tr>
                                                </thead>

                                                <tbody>
                                                    {data.specialists.map((s) => (
                                                        <tr key={s.name}>
                                                            <td>
                                                                <span className="avatar">
                                                                    {s.name.slice(-1)}
                                                                </span>
                                                                <b>{s.name}</b>
                                                            </td>
                                                            <td>{live ? s.total : s.submitted}</td>
                                                            <td>{s.counts.won}</td>
                                                            <td>{s.counts.lost}</td>
                                                            <td>{s.counts.passed}</td>
                                                            <td>{percent(s.winRate)}</td>
                                                            <td>{currency(s.awarded)}</td>
                                                            <td>{currency(s.pipeline)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </section>
                                )}

                                {view === "Quotes" && (
                                    <section className="card table-card">
                                        <div className="card-heading">
                                            <div>
                                                <h2>Opportunities</h2>
                                                <p>
                                                    {quotes.length} matching{" "}
                                                    {live ? "quotes" : "sample records"}
                                                </p>
                                            </div>

                                            <button className="secondary" onClick={exportCsv}>
                                                <ArrowDownToLine size={16} /> Export CSV
                                            </button>
                                        </div>

                                        <div className="table-filters">
                                            <label className="search">
                                                <Search size={16} />
                                                <input
                                                    placeholder="Search quotes or specialists"
                                                    value={search}
                                                    onChange={(e) => {
                                                        setSearch(e.target.value);
                                                        setVisibleRows(pageSize);
                                                    }}
                                                />
                                            </label>

                                            <select
                                                aria-label="Filter by status"
                                                value={status}
                                                onChange={(e) => {
                                                    setStatus(e.target.value as Status | "all");
                                                    setVisibleRows(pageSize);
                                                }}
                                            >
                                                <option value="all">All statuses</option>
                                                {statuses.map((s) => (
                                                    <option value={s} key={s}>
                                                        {statusLabels[s]}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="table-scroll">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Quote</th>
                                                        <th>Customer</th>
                                                        <th>Specialist</th>
                                                        <th>Date</th>
                                                        <th>Status</th>
                                                        {live && <th>QuoteWerks status</th>}
                                                        <th>Quote value</th>
                                                    </tr>
                                                </thead>

                                                <tbody>
                                                    {quotes.slice(0, visibleRows).map((q) => (
                                                        <tr key={q.id}>
                                                            <td>
                                                                <b>{q.quoteNo}</b>
                                                            </td>
                                                            <td>{q.customer}</td>
                                                            <td>{q.specialist}</td>
                                                            <td>{q.quoteDate}</td>
                                                            <td>
                                                                <span
                                                                    className={`status ${q.status}`}
                                                                >
                                                                    {statusLabels[q.status]}
                                                                </span>
                                                            </td>
                                                            {live && (
                                                                <td>{q.sourceStatus || "—"}</td>
                                                            )}
                                                            <td>{currency(q.valueCents)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>

                                            {!quotes.length && (
                                                <p className="no-results">No matching quotes.</p>
                                            )}
                                        </div>

                                        {quotes.length > visibleRows && (
                                            <button
                                                className="secondary show-quotes"
                                                onClick={() => setVisibleRows((n) => n + pageSize)}
                                            >
                                                Show more quotes
                                            </button>
                                        )}
                                    </section>
                                )}
                            </>
                        )
                    )}

                    <footer className="text-[#d4af37]">
                        <p>
                            © {year} Aviate Enterprises, Inc.{" "}
                            <span>Analytics · Development v0.1</span>
                        </p>
                    </footer>
                </main>
            </div>
        </div>
    );
}
