"use client";

import Image from "next/image";
import { useMemo, useState, type FormEvent } from "react";
import {
    Activity,
    ArrowDownToLine,
    BarChart3,
    CalendarDays,
    Database,
    LayoutDashboard,
    ListFilter,
    LockKeyhole,
    RefreshCw,
    Users,
    Wallet,
} from "lucide-react";
import type { AviateReport, DateRange, Outcome, ReportPeriods } from "../server/aviate-reporting";
import { downloadCsv } from "./csv";
import { quoteRegisterCsv, sourceExceptionsCsv } from "./dashboard-csv";
import SpecialistPerformance from "./specialist-performance";
import ThemeToggle from "./theme-toggle";

const destinations = [
    { name: "Overview", icon: LayoutDashboard },
    { name: "Quotes", icon: ListFilter },
    { name: "Open workload", icon: CalendarDays },
    { name: "Order activity", icon: Activity },
    { name: "Agencies", icon: Users },
    { name: "BPA purchases", icon: Wallet },
    { name: "Specialists", icon: Users },
    { name: "Management", icon: LockKeyhole },
    { name: "Data quality", icon: Database },
] as const;

const labels: Record<Outcome, string> = {
    open: "Open",
    approved: "Approved / submitted",
    sourcesSought: "Sources sought",
    awarded: "Awarded",
    dead: "Dead",
    expired: "Timed-out loss",
    withdrawn: "Withdrawn",
    review: "Needs review",
};

const classes: Record<Outcome, string> = {
    open: "open",
    approved: "open",
    sourcesSought: "unclassified",
    awarded: "won",
    dead: "lost",
    expired: "lost",
    withdrawn: "passed",
    review: "unclassified",
};

const dollars = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
});

const numbers = new Intl.NumberFormat("en-US");
const currency = (cents: number | null) => (cents === null ? "—" : dollars.format(cents / 100));
const count = (n: number | null) => (n === null ? "—" : numbers.format(n));
const percent = (n: number | null) => (n === null ? "—" : (n * 100).toFixed(1) + "%");
const monthLabel = (value: string) =>
    new Date(value + "-02T00:00:00Z").toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
const periodLabel = (period: DateRange) => period.from + " to " + period.to;
const importDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    dateStyle: "medium",
});

function DateFields({
    label,
    value,
    update,
}: {
    label: string;
    value: DateRange;
    update: (value: DateRange) => void;
}) {
    return (
        <fieldset className="report-dates">
            <legend>{label}</legend>

            <label>
                From
                <input
                    aria-label={label + " from"}
                    type="date"
                    value={value.from}
                    max={value.to}
                    onChange={(e) => update({ ...value, from: e.target.value })}
                    required
                />
            </label>

            <label>
                To
                <input
                    aria-label={label + " to"}
                    type="date"
                    value={value.to}
                    min={value.from}
                    onChange={(e) => update({ ...value, to: e.target.value })}
                    required
                />
            </label>
        </fieldset>
    );
}

export default function AviateDashboard({ initial }: { initial: AviateReport }) {
    const [view, setView] = useState<(typeof destinations)[number]["name"]>("Overview");
    const [report, setReport] = useState(initial);
    const [periods, setPeriods] = useState(initial.periods);
    const [credential, setCredential] = useState("");
    const [secret, setSecret] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [exceptionSearch, setExceptionSearch] = useState("");
    const [outcome, setOutcome] = useState<Outcome | "all">("all");
    const [limit, setLimit] = useState(100);
    const [archiveDates, setArchiveDates] = useState<string[]>([]);
    const [archive, setArchive] = useState<{ day: string; capturedAt: string } | null>(null);
    const [livePeriods, setLivePeriods] = useState(initial.periods);

    const filtered = useMemo(
        () =>
            report.quotes.filter(
                (row) =>
                    (outcome === "all" || row.outcome === outcome) &&
                    [
                        row.base,
                        row.number,
                        row.agency,
                        row.docStatus,
                        row.sourceStatus,
                        row.trackerStatus ?? "",
                        row.awardDocument?.number ?? "",
                    ].some((value) => value.toLowerCase().includes(search.trim().toLowerCase())),
            ),
        [report.quotes, search, outcome],
    );

    const unavailable = report.evidenceUnavailable;
    const delayedSources = [
        {
            name: "QuoteWerks",
            importedAt: report.importedAt,
            status: report.refreshStatus?.quoteWerks,
        },
        {
            name: "Tracker",
            importedAt: report.tracker?.importedAt,
            status: report.refreshStatus?.tracker,
        },
    ].filter(({ status }) => status && status.state !== "current");
    const exceptionQuery = exceptionSearch.trim().toLowerCase();
    const managementUnlocked = Boolean(credential && report.staff);
    const matchingExceptions = exceptionQuery
        ? report.exceptions.filter((row) =>
              [
                  row.source,
                  row.number,
                  row.status,
                  row.reason,
                  managementUnlocked ? (row.relatedDocument ?? "") : "",
              ].some((value) => value.toLowerCase().includes(exceptionQuery)),
          )
        : report.exceptions;
    const orderMoney = (value: number) => currency(unavailable ? null : value);
    const orderCount = (value: number) => count(unavailable ? null : value);
    const awardRevenue = report.finance.missingValues
        ? "Known pretax values"
        : "Pretax purchase subtotal";
    const orderValueToQuoteValue =
        unavailable ||
        report.cohort.quotedValue <= 0 ||
        (report.finance.purchases > 0 && report.finance.missingValues === report.finance.purchases)
            ? null
            : report.finance.orderValue / report.cohort.quotedValue;

    async function load(next: ReportPeriods, access = credential, snapshot?: string) {
        setBusy(true);
        setError("");

        const query = snapshot
            ? new URLSearchParams({ snapshot })
            : new URLSearchParams({
                  from: next.cohort.from,
                  to: next.cohort.to,
                  awardFrom: next.awards.from,
                  awardTo: next.awards.to,
                  purchaseFrom: next.purchases.from,
                  purchaseTo: next.purchases.to,
                  asOf: next.asOf,
              });

        try {
            const response = await fetch("/api/analytics?" + query, {
                headers: access ? { "X-Analytics-Management": access } : {},
                cache: "no-store",
            });

            if (!response.ok) {
                throw new Error((await response.json()).error || "Could not load reporting data");
            }

            const result: {
                reporting?: AviateReport;
                archiveDates?: string[];
                archive?: { day: string; capturedAt: string };
            } = await response.json();
            if (!result.reporting) {
                throw new Error("The QuoteWerks report is unavailable");
            }

            setReport(result.reporting);
            setArchive(result.archive ?? null);
            setArchiveDates(result.archiveDates ?? []);
            if (!result.archive) {
                setLivePeriods(result.reporting.periods);
            }
            setLimit(100);
            return true;
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Could not load reporting data");
            return false;
        } finally {
            setBusy(false);
        }
    }

    function apply(e: FormEvent) {
        e.preventDefault();
        void load(view === "Open workload" ? { ...report.periods, asOf: periods.asOf } : periods);
    }

    async function unlock(e: FormEvent) {
        e.preventDefault();
        if (await load(report.periods, secret)) {
            setCredential(secret);
            setSecret("");
        }
    }

    function lock() {
        setCredential("");
        setSecret("");
        setArchiveDates([]);
        setArchive(null);
        setReport(initial);
        void load(livePeriods, "");
    }

    function accessPanel(description: string) {
        return (
            <section className="card">
                <div className="card-heading">
                    <div>
                        <h2>Management access</h2>
                        <p>{description}</p>
                    </div>
                </div>

                <form className="management-form" onSubmit={unlock}>
                    <label>
                        Management key
                        <input
                            type="password"
                            autoComplete="off"
                            required
                            value={secret}
                            onChange={(e) => setSecret(e.target.value)}
                        />
                    </label>

                    <button className="primary" disabled={busy}>
                        Unlock reports
                    </button>
                </form>
            </section>
        );
    }

    function exportQuotes() {
        const file = quoteRegisterCsv(filtered, labels, report.periods);
        downloadCsv(file.filename, file.header, file.rows);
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

                <div className="nav-label">REPORTS</div>

                <nav aria-label="Reporting navigation">
                    {destinations.map(({ name, icon: Icon }) => (
                        <button
                            key={name}
                            className={view === name ? "nav active" : "nav"}
                            aria-current={view === name ? "page" : undefined}
                            onClick={() => {
                                setView(name);
                                setError("");
                            }}
                        >
                            <Icon size={18} />
                            {name}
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
                                <i />
                                Imported snapshot
                            </small>
                        </div>
                    </div>
                </div>
            </aside>

            <div className="workspace">
                <header className="topbar">
                    <div>
                        Contracting intelligence <span className="breadcrumb">/ {view}</span>
                    </div>

                    <div className="top-actions">
                        <span className="demo-badge">
                            <i />
                            QuoteWerks data
                        </span>

                        <ThemeToggle />

                        <button
                            className="icon-button"
                            aria-label="Refresh analytics"
                            disabled={busy || !!archive}
                            onClick={() => void load(report.periods)}
                        >
                            <RefreshCw size={18} />
                        </button>
                    </div>
                </header>

                <main>
                    <div className="page-head">
                        <div>
                            <h1>{view === "Overview" ? "Performance overview" : view}</h1>
                            <p>
                                {report.coverage
                                    ? "Source documents through " + report.coverage
                                    : "Source document date unavailable"}
                                {report.importedAt
                                    ? " • QuoteWerks imported " +
                                      importDate.format(new Date(report.importedAt))
                                    : ""}
                                {report.tracker &&
                                    " • Tracker imported " +
                                        importDate.format(new Date(report.tracker.importedAt))}
                            </p>
                        </div>
                    </div>

                    {archive && (
                        <div className="card table-filters" role="status">
                            <span>
                                Archived report for {archive.day} · Saved{" "}
                                {importDate.format(new Date(archive.capturedAt))}
                            </span>
                            <button
                                className="secondary"
                                disabled={busy}
                                onClick={() => void load(livePeriods)}
                            >
                                Return to live report
                            </button>
                        </div>
                    )}

                    {!archive && delayedSources.length > 0 && (
                        <div className="notice" role="status">
                            <div>
                                <strong>Source refresh needs attention.</strong>
                                {delayedSources.map(({ name, importedAt, status }) => (
                                    <p key={name}>
                                        {status?.state === "stale" && importedAt
                                            ? name +
                                              " last refreshed " +
                                              importDate.format(new Date(importedAt)) +
                                              "."
                                            : name + " has no successful import yet."}{" "}
                                        Expected a snapshot dated {status?.expectedDate} or later.
                                    </p>
                                ))}
                            </div>
                        </div>
                    )}

                    {unavailable && (
                        <div className="notice" role="status">
                            <strong>Order linkage needs review.</strong> The snapshot has eligible
                            order documents that could not be linked to distinct purchases.
                        </div>
                    )}

                    {error && (
                        <div className="notice" role="alert">
                            {error}
                        </div>
                    )}

                    {!archive && view !== "Data quality" && (
                        <form onSubmit={apply} className="report-periods">
                            {view !== "Open workload" &&
                                (["cohort", "awards", "purchases"] as const).map((key, index) => (
                                    <DateFields
                                        key={key}
                                        label={
                                            [
                                                "Quote creation period",
                                                "Award period",
                                                "Purchase period",
                                            ][index]
                                        }
                                        value={periods[key]}
                                        update={(value) =>
                                            setPeriods((current) => ({ ...current, [key]: value }))
                                        }
                                    />
                                ))}

                            <label className="report-as-of">
                                Outcomes as of
                                <input
                                    type="date"
                                    value={periods.asOf}
                                    onChange={(e) =>
                                        setPeriods((current) => ({
                                            ...current,
                                            asOf: e.target.value,
                                        }))
                                    }
                                    required
                                />
                            </label>

                            <button className="primary" type="submit" disabled={busy}>
                                {busy ? "Loading…" : "Apply dates"}
                            </button>
                        </form>
                    )}

                    {view === "Overview" && (
                        <>
                            <div className="metrics">
                                {[
                                    {
                                        label: "Unique opportunities",
                                        value: count(report.cohort.total),
                                        detail: periodLabel(report.periods.cohort),
                                        icon: ListFilter,
                                    },
                                    {
                                        label: "Unique awards received",
                                        value: orderCount(report.awards),
                                        detail: periodLabel(report.periods.awards),
                                        icon: Activity,
                                    },
                                    {
                                        label: "Creation-cohort win rate",
                                        value: percent(report.cohort.winRate),
                                        detail:
                                            count(report.cohort.eligible) +
                                            " eligible quotes, including open and submitted",
                                        icon: BarChart3,
                                    },
                                    {
                                        label: "Decided quote win rate",
                                        value: percent(report.cohort.decidedWinRate),
                                        detail:
                                            orderCount(report.cohort.counts.awarded) +
                                            " wins across " +
                                            count(report.cohort.decided) +
                                            " decided quotes",
                                        icon: BarChart3,
                                    },
                                    {
                                        label: "Order value",
                                        value: orderMoney(report.finance.orderValue),
                                        detail: awardRevenue,
                                        icon: Wallet,
                                    },
                                    {
                                        label: "Total profit",
                                        value: orderMoney(report.finance.profit),
                                        detail: "QuoteWerks order profit",
                                        icon: Wallet,
                                    },
                                    {
                                        label: "Weighted margin",
                                        value: percent(report.finance.weightedMargin),
                                        detail: "Profit divided by eligible order value",
                                        icon: BarChart3,
                                    },
                                    {
                                        label: "Simple average margin",
                                        value: percent(report.finance.averageMargin),
                                        detail: "Mean order margin",
                                        icon: BarChart3,
                                    },
                                    {
                                        label: "Open over 30 days",
                                        value: count(report.agedOpenWorkload.length),
                                        detail:
                                            "All creation periods · As of " + report.periods.asOf,
                                        icon: CalendarDays,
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

                            <section className="card table-card">
                                <div className="card-heading">
                                    <div>
                                        <h2>Monthly reporting</h2>
                                        <p>
                                            Each measure uses its selected period. A dash marks a
                                            month outside that measure’s period or an unavailable
                                            result.
                                        </p>
                                    </div>
                                </div>

                                <div className="table-scroll">
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>Month</th>
                                                <th>Opportunities created</th>
                                                <th>Cohort wins</th>
                                                <th>Cohort losses</th>
                                                <th>Cohort win rate</th>
                                                <th>Awards received</th>
                                                <th>Purchases</th>
                                                <th>Order value</th>
                                                <th>Profit</th>
                                                <th>Weighted margin</th>
                                            </tr>
                                        </thead>

                                        <tbody>
                                            {report.monthly.map((row) => {
                                                const covers = (range: DateRange) =>
                                                    range.from.slice(0, 7) <= row.month &&
                                                    row.month <= range.to.slice(0, 7);
                                                const cohortMonth = covers(report.periods.cohort);
                                                const awardMonth = covers(report.periods.awards);
                                                const purchaseMonth = covers(
                                                    report.periods.purchases,
                                                );
                                                return (
                                                    <tr key={row.month}>
                                                        <th scope="row">{monthLabel(row.month)}</th>
                                                        <td>
                                                            {count(cohortMonth ? row.total : null)}
                                                        </td>
                                                        <td>
                                                            {cohortMonth
                                                                ? orderCount(row.counts.awarded)
                                                                : "—"}
                                                        </td>
                                                        <td>
                                                            {cohortMonth ? count(row.losses) : "—"}
                                                        </td>
                                                        <td>
                                                            {percent(
                                                                cohortMonth ? row.winRate : null,
                                                            )}
                                                        </td>
                                                        <td>
                                                            {awardMonth
                                                                ? orderCount(row.awards)
                                                                : "—"}
                                                        </td>
                                                        <td>
                                                            {purchaseMonth
                                                                ? orderCount(row.purchases)
                                                                : "—"}
                                                        </td>
                                                        <td>
                                                            {purchaseMonth
                                                                ? orderMoney(row.orderValue)
                                                                : "—"}
                                                        </td>
                                                        <td>
                                                            {purchaseMonth
                                                                ? orderMoney(row.profit)
                                                                : "—"}
                                                        </td>
                                                        <td>
                                                            {percent(
                                                                purchaseMonth
                                                                    ? row.weightedMargin
                                                                    : null,
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>

                                    {!report.monthly.length && (
                                        <p className="no-results">
                                            No records in the selected periods.
                                        </p>
                                    )}
                                </div>
                            </section>

                            <section className="card">
                                <div className="card-heading">
                                    <div>
                                        <h2>Opportunity lifecycle</h2>
                                        <p>
                                            {currency(report.cohort.quotedValue)} in known pretax
                                            quote value
                                        </p>
                                        <p>
                                            <strong>{percent(orderValueToQuoteValue)}</strong> order
                                            value as a share of known pretax quote value
                                        </p>
                                        <p>
                                            Uses the selected purchase and quote creation periods.
                                        </p>
                                    </div>
                                </div>

                                <div className="outcome-list">
                                    {(Object.keys(labels) as Outcome[]).map((key) => (
                                        <div key={key}>
                                            <span>
                                                <i className={classes[key]} />
                                                {labels[key]}
                                            </span>
                                            <strong>
                                                {key === "awarded"
                                                    ? orderCount(report.cohort.counts[key])
                                                    : count(report.cohort.counts[key])}
                                            </strong>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        </>
                    )}

                    {view === "Quotes" && (
                        <section className="card table-card">
                            <div className="card-heading">
                                <div>
                                    <h2>Quote register</h2>
                                    <p>
                                        {count(filtered.length)} matching opportunities. Aviate
                                        DocStatus uses linked orders and quote lifecycle rules.
                                    </p>
                                </div>

                                <button className="secondary" onClick={exportQuotes}>
                                    <ArrowDownToLine size={16} />
                                    Export CSV
                                </button>
                            </div>

                            <div className="table-filters">
                                <label className="search">
                                    <input
                                        aria-label="Search quotes"
                                        placeholder="Search file, agency or status"
                                        value={search}
                                        onChange={(e) => {
                                            setSearch(e.target.value);
                                            setLimit(100);
                                        }}
                                    />
                                </label>

                                <select
                                    aria-label="Opportunity outcome"
                                    value={outcome}
                                    onChange={(e) => {
                                        setOutcome(e.target.value as Outcome | "all");
                                        setLimit(100);
                                    }}
                                >
                                    <option value="all">All outcomes</option>
                                    {(Object.keys(labels) as Outcome[]).map((key) => (
                                        <option value={key} key={key}>
                                            {labels[key]}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="table-scroll">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Base file</th>
                                            <th>Latest quote</th>
                                            <th>Agency</th>
                                            <th>Created</th>
                                            <th>Aviate DocStatus</th>
                                            <th>QuoteWerks status</th>
                                            {report.tracker && <th>Tracker status</th>}
                                            <th>Award document</th>
                                            <th>Pretax value</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {filtered.slice(0, limit).map((row) => (
                                            <tr key={row.base}>
                                                <th scope="row">{row.base}</th>
                                                <td>{row.number}</td>
                                                <td>{row.agency}</td>
                                                <td>{row.created}</td>
                                                <td>
                                                    <span
                                                        className={"status " + classes[row.outcome]}
                                                    >
                                                        {row.docStatus}
                                                    </span>
                                                    {row.agedOpen && " Over 30 days"}
                                                </td>
                                                <td>{row.sourceStatus || "—"}</td>
                                                {report.tracker && (
                                                    <td>{row.trackerStatus || "—"}</td>
                                                )}
                                                <td title={row.awardDocument?.sourceStatus}>
                                                    {row.awardDocument?.number || "—"}
                                                </td>
                                                <td>{currency(row.value)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>

                                {!filtered.length && (
                                    <p className="no-results">No matching opportunities.</p>
                                )}
                            </div>

                            {filtered.length > limit && (
                                <button
                                    className="secondary show-quotes"
                                    onClick={() => setLimit((value) => value + 100)}
                                >
                                    Show more quotes
                                </button>
                            )}
                        </section>
                    )}

                    {view === "Open workload" && (
                        <OpenWorkload
                            rows={report.agedOpenWorkload}
                            asOf={report.periods.asOf}
                            management={managementUnlocked}
                        />
                    )}

                    {view === "Agencies" && (
                        <BreakdownTable
                            title="Agency performance"
                            rows={report.agency}
                            unavailable={unavailable}
                        />
                    )}

                    {view === "Order activity" && <RecordedOrderActivity report={report} />}
                    {view === "BPA purchases" && (
                        <section className="card">
                            <div className="card-heading">
                                <div>
                                    <h2>Recurring contract activity</h2>
                                    <p>
                                        Contracts active in the purchase period. Values include all
                                        available transactions through the selected outcomes date.
                                    </p>
                                </div>
                            </div>

                            {report.bpas.length === 0 && (
                                <p className="no-results">
                                    No qualifying BPA activity in the selected purchase period.
                                </p>
                            )}

                            {report.bpas.map((bpa) => (
                                <details className="bpa-contract" key={bpa.base}>
                                    <summary>
                                        <strong>{bpa.base}</strong> {bpa.agency} ·{" "}
                                        {count(bpa.purchases)} purchases ·{" "}
                                        {currency(bpa.orderValue)} · {currency(bpa.profit)} profit
                                        {managementUnlocked && (
                                            <>
                                                {" "}
                                                · Original Contract Specialist{" "}
                                                {bpa.originalRep ?? "Unassigned"}
                                            </>
                                        )}
                                    </summary>

                                    <div className="table-scroll">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Purchase</th>
                                                    <th>Invoice</th>
                                                    <th>Order date</th>
                                                    <th>Order value</th>
                                                    <th>Profit</th>
                                                    <th>First award</th>
                                                    {managementUnlocked && (
                                                        <th>Purchase Sales Rep</th>
                                                    )}
                                                </tr>
                                            </thead>

                                            <tbody>
                                                {bpa.transactions.map((row, index) => (
                                                    <tr key={row.number + ":" + index}>
                                                        <td>
                                                            {row.purchase
                                                                ? "P" + row.purchase
                                                                : row.isAward
                                                                  ? "P1"
                                                                  : "Unnumbered"}
                                                        </td>
                                                        <td>{row.invoice ?? "—"}</td>
                                                        <td>
                                                            {row.date ?? "—"}
                                                            {row.dateSource && (
                                                                <div>{row.dateSource}</div>
                                                            )}
                                                        </td>
                                                        <td>{currency(row.value)}</td>
                                                        <td>{currency(row.profit)}</td>
                                                        <td>{row.isAward ? "Yes" : "—"}</td>
                                                        {managementUnlocked && (
                                                            <td>
                                                                {"rep" in row
                                                                    ? String(row.rep)
                                                                    : "—"}
                                                            </td>
                                                        )}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </details>
                            ))}
                        </section>
                    )}

                    {view === "Specialists" &&
                        (!credential || !report.staff ? (
                            accessPanel(
                                "Enter the management key to compare specialists and review individual performance.",
                            )
                        ) : (
                            <>
                                <button
                                    className="secondary show-quotes"
                                    onClick={lock}
                                    disabled={busy}
                                >
                                    Lock management reports
                                </button>

                                <SpecialistPerformance
                                    specialists={report.staff.specialists}
                                    quotes={report.quotes}
                                    periods={report.periods}
                                    evidenceUnavailable={unavailable}
                                />
                            </>
                        ))}

                    {view === "Management" &&
                        (!credential || !report.staff ? (
                            accessPanel(
                                "Specialist, intake and contact details require a management key.",
                            )
                        ) : (
                            <>
                                <button
                                    className="secondary show-quotes"
                                    onClick={lock}
                                    disabled={busy}
                                >
                                    Lock management reports
                                </button>
                                <section className="card">
                                    <div className="card-heading">
                                        <div>
                                            <h2>Historical reports</h2>
                                            <p>
                                                Daily reports retain the totals and periods captured
                                                after both sources refreshed.
                                            </p>
                                        </div>
                                    </div>
                                    {archiveDates.length ? (
                                        <div className="table-filters">
                                            <select
                                                aria-label="Report snapshot"
                                                value={archive?.day ?? ""}
                                                disabled={busy}
                                                onChange={(event) =>
                                                    void load(
                                                        livePeriods,
                                                        credential,
                                                        event.target.value || undefined,
                                                    )
                                                }
                                            >
                                                <option value="">Live report</option>
                                                {archiveDates.map((day) => (
                                                    <option key={day} value={day}>
                                                        {day}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    ) : (
                                        <p>No daily reports have been archived yet.</p>
                                    )}
                                </section>
                                <section className="card table-card">
                                    <div className="card-heading">
                                        <div>
                                            <h2>Intake by Prepared By</h2>
                                            <p>Attribution from the original quote.</p>
                                        </div>
                                    </div>
                                    <div className="table-scroll">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Prepared By</th>
                                                    <th>Opportunities</th>
                                                    <th>Approved / submitted</th>
                                                    <th>Cohort awards</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {report.staff.intake.map((row) => (
                                                    <tr key={row.name}>
                                                        <th scope="row">{row.name}</th>
                                                        <td>{count(row.total)}</td>
                                                        <td>{count(row.counts.approved)}</td>
                                                        <td>{orderCount(row.counts.awarded)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </section>
                                <BreakdownTable
                                    title="Customer contact performance"
                                    rows={report.contacts}
                                    unavailable={unavailable}
                                />
                            </>
                        ))}
                    {view === "Data quality" && (
                        <section className="card source-page">
                            <div className="card-heading">
                                <div>
                                    <h2>Source exceptions</h2>
                                    <p>
                                        Snapshot totals through the selected outcomes date. The
                                        reporting rules are in the repository README.
                                    </p>
                                </div>
                            </div>
                            <dl>
                                {(
                                    [
                                        [
                                            "QuoteWerks records with an exact Order status",
                                            report.diagnostics.exactOrderStatuses,
                                        ],
                                        ...(report.tracker
                                            ? ([
                                                  [
                                                      "QuoteWerks order records corroborated by Tracker",
                                                      report.diagnostics.trackerConfirmedOrders,
                                                  ],
                                                  [
                                                      "Short invoice prefixes reconciled",
                                                      report.diagnostics.trackerLegacyInvoices,
                                                  ],
                                                  [
                                                      "Missing purchase numbers recovered",
                                                      report.diagnostics.trackerRecoveredPurchases,
                                                  ],
                                                  [
                                                      "Shared invoices matched by receipt date and subtotal",
                                                      report.diagnostics
                                                          .trackerSharedInvoiceMatches,
                                                  ],
                                                  [
                                                      "QuoteWerks order records canceled in Tracker",
                                                      report.diagnostics.trackerCancelledOrders,
                                                  ],
                                                  [
                                                      "QuoteWerks order records needing Tracker reconciliation",
                                                      report.diagnostics.trackerOrdersForReview,
                                                  ],
                                                  [
                                                      "Matched orders with different pretax subtotals",
                                                      report.diagnostics.trackerSubtotalMismatches,
                                                  ],
                                                  [
                                                      "Tracker order records without a QuoteWerks match",
                                                      report.tracker.unmatchedOrders,
                                                  ],
                                              ] as const)
                                            : []),
                                        [
                                            "Order documents eligible before matching",
                                            report.diagnostics.eligibleOrderDocuments,
                                        ],
                                        [
                                            "Order documents inferred from document type",
                                            report.diagnostics.inferredOrderDocuments,
                                        ],
                                        [
                                            "Order documents with pending or adverse status",
                                            report.diagnostics.orderDocumentsAwaitingReview,
                                        ],
                                        [
                                            "Unsupported file numbers",
                                            report.diagnostics.unsupportedFiles,
                                        ],
                                        [
                                            "Conflicting revision references",
                                            report.diagnostics.conflictingMasters,
                                        ],
                                        [
                                            "Invoice numbers shared across opportunities",
                                            report.diagnostics.conflictingInvoices,
                                        ],
                                        [
                                            "Ambiguous purchases",
                                            report.diagnostics.ambiguousTransactions,
                                        ],
                                        [
                                            "Duplicate order records",
                                            report.diagnostics.duplicateOrderRecords,
                                        ],
                                        [
                                            "Undated qualifying orders",
                                            report.diagnostics.undatedOrders,
                                        ],
                                        [
                                            "Follow-on purchases without a first award",
                                            report.diagnostics.followOnWithoutAward,
                                        ],
                                        [
                                            "Missing cohort dates",
                                            report.diagnostics.missingCohortDates,
                                        ],
                                        [
                                            "Document-date fallback for creation",
                                            report.diagnostics.creationDateFallbacks,
                                        ],
                                        [
                                            "Missing subtotals in purchase period",
                                            report.finance.missingValues,
                                        ],
                                        [
                                            "Missing profit in purchase period",
                                            report.finance.missingProfit,
                                        ],
                                    ] as const
                                ).map(([label, value]) => (
                                    <div className="report-diagnostic" key={label}>
                                        <dt>{label}</dt>
                                        <dd>{count(value)}</dd>
                                    </div>
                                ))}
                            </dl>
                            {report.exceptions.length > 0 && (
                                <details>
                                    <summary>
                                        {managementUnlocked ? "Review register" : "Review examples"}
                                    </summary>
                                    <div className="table-filters">
                                        <input
                                            aria-label="Search source exceptions"
                                            placeholder="Search file, source, status or issue"
                                            value={exceptionSearch}
                                            onChange={(event) =>
                                                setExceptionSearch(event.target.value)
                                            }
                                        />
                                        {managementUnlocked ? (
                                            <button
                                                className="secondary"
                                                disabled={!matchingExceptions.length}
                                                onClick={() => {
                                                    const file = sourceExceptionsCsv(
                                                        matchingExceptions,
                                                        report.periods.asOf,
                                                    );
                                                    downloadCsv(
                                                        file.filename,
                                                        file.header,
                                                        file.rows,
                                                    );
                                                }}
                                            >
                                                <ArrowDownToLine size={16} /> Export matching CSV
                                            </button>
                                        ) : (
                                            <button
                                                className="secondary"
                                                onClick={() => setView("Management")}
                                            >
                                                Unlock full register
                                            </button>
                                        )}
                                    </div>
                                    <p>
                                        Showing {count(Math.min(matchingExceptions.length, 100))} of{" "}
                                        {count(matchingExceptions.length)} matching records.
                                    </p>
                                    <div className="table-scroll">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Source</th>
                                                    <th>Document ID</th>
                                                    <th>Document number</th>
                                                    <th>Source date</th>
                                                    <th>Source status</th>
                                                    <th>Issue</th>
                                                    {managementUnlocked && (
                                                        <th>Possible QuoteWerks order</th>
                                                    )}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {matchingExceptions.slice(0, 100).map((row) => (
                                                    <tr
                                                        key={
                                                            row.source +
                                                            ":" +
                                                            row.id +
                                                            ":" +
                                                            row.reason
                                                        }
                                                    >
                                                        <td>{row.source}</td>
                                                        <td>{row.id}</td>
                                                        <td>{row.number || "—"}</td>
                                                        <td>{row.date || "—"}</td>
                                                        <td>{row.status || "—"}</td>
                                                        <td>
                                                            {row.reason}
                                                            {managementUnlocked &&
                                                                row.subtotals && (
                                                                    <>
                                                                        <br />
                                                                        QuoteWerks{" "}
                                                                        {currency(
                                                                            row.subtotals
                                                                                .quoteWerks,
                                                                        )}{" "}
                                                                        · Tracker{" "}
                                                                        {currency(
                                                                            row.subtotals.tracker,
                                                                        )}
                                                                    </>
                                                                )}
                                                        </td>
                                                        {managementUnlocked && (
                                                            <td>{row.relatedDocument || "—"}</td>
                                                        )}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </details>
                            )}
                        </section>
                    )}
                    <footer>© Aviate Enterprises, Inc.</footer>
                </main>
            </div>
        </div>
    );
}

function OpenWorkload({
    rows,
    asOf,
    management,
}: {
    rows: AviateReport["agedOpenWorkload"];
    asOf: string;
    management: boolean;
}) {
    const [search, setSearch] = useState("");
    const [rep, setRep] = useState("");
    const [limit, setLimit] = useState(100);
    const query = search.trim().toLowerCase();
    const reps = [
        ...new Set(rows.flatMap((row) => (row.assignedRep ? [row.assignedRep] : []))),
    ].sort((a, b) => a.localeCompare(b));
    const matching = rows.filter(
        (row) =>
            (!management || !rep || row.assignedRep === rep) &&
            [
                row.base,
                row.number,
                row.agency,
                row.docStatus,
                row.sourceStatus,
                row.trackerStatus ?? "",
            ].some((value) => value.toLowerCase().includes(query)),
    );

    return (
        <section className="card table-card">
            <div className="card-heading">
                <div>
                    <h2>Files open over 30 days</h2>
                    <p>
                        {count(rows.length)} files across all creation periods as of {asOf}. Days
                        open are measured from the original creation date.
                    </p>
                </div>
            </div>
            <div className="table-filters">
                <input
                    aria-label="Search open workload"
                    placeholder="Search file, agency or status"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setLimit(100);
                    }}
                />
                {management && (
                    <select
                        aria-label="Current Sales Rep"
                        value={rep}
                        onChange={(event) => {
                            setRep(event.target.value);
                            setLimit(100);
                        }}
                    >
                        <option value="">All current Sales Reps</option>
                        {reps.map((name) => (
                            <option key={name}>{name}</option>
                        ))}
                    </select>
                )}
            </div>
            <div className="table-scroll">
                <table>
                    <thead>
                        <tr>
                            <th>Base file</th>
                            <th>Latest quote</th>
                            <th>Agency</th>
                            <th>Created</th>
                            <th>Days open</th>
                            <th>QuoteWerks status</th>
                            <th>Tracker status</th>
                            <th>Aviate DocStatus</th>
                            {management && <th>Current Sales Rep</th>}
                            <th>Pretax quote value</th>
                        </tr>
                    </thead>
                    <tbody>
                        {matching.slice(0, limit).map((row) => (
                            <tr key={row.base}>
                                <th scope="row">{row.base}</th>
                                <td>{row.number}</td>
                                <td>{row.agency}</td>
                                <td>{row.since}</td>
                                <td>{count(row.days)}</td>
                                <td>{row.sourceStatus || "—"}</td>
                                <td>{row.trackerStatus || "—"}</td>
                                <td>
                                    <span className={"status " + classes[row.outcome]}>
                                        {row.docStatus}
                                    </span>
                                </td>
                                {management && <td>{row.assignedRep ?? "—"}</td>}
                                <td>{currency(row.value)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {!matching.length && (
                    <p className="no-results">No matching open files over 30 days.</p>
                )}
            </div>
            {matching.length > limit && (
                <button
                    className="secondary show-quotes"
                    onClick={() => setLimit((value) => value + 100)}
                >
                    Show more files
                </button>
            )}
        </section>
    );
}

function RecordedOrderActivity({ report }: { report: AviateReport }) {
    const { recordedOrders, periods, monthly } = report;
    const months = monthly.filter((row) => row.orderDocumentCount > 0);
    return (
        <>
            <div className="metrics">
                <section className="metric">
                    <div>
                        <p>Recorded order documents</p>
                        <ListFilter size={18} />
                    </div>
                    <strong>{count(recordedOrders.orderDocumentCount)}</strong>
                    <small>{periodLabel(periods.purchases)}</small>
                </section>
                <section className="metric">
                    <div>
                        <p>Pretax document subtotal</p>
                        <Wallet size={18} />
                    </div>
                    <strong>{currency(recordedOrders.orderDocumentSubtotal)}</strong>
                    <small>
                        {count(recordedOrders.missingOrderDocumentSubtotals)} documents without a
                        subtotal
                    </small>
                </section>
            </div>
            <section className="card table-card">
                <div className="card-heading">
                    <div>
                        <h2>Order documents by QuoteWerks status</h2>
                        <p>
                            Active, noncancelled order-type documents in the purchase period. Each
                            source document counts once. One purchase can have multiple documents.
                        </p>
                    </div>
                </div>
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>QuoteWerks status</th>
                                <th>Documents</th>
                                <th>Known pretax subtotal</th>
                            </tr>
                        </thead>
                        <tbody>
                            {recordedOrders.byStatus.map((row) => (
                                <tr key={row.status}>
                                    <th scope="row">{row.status}</th>
                                    <td>{count(row.orderDocumentCount)}</td>
                                    <td>{currency(row.orderDocumentSubtotal)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {!recordedOrders.orderDocumentCount && (
                        <p className="no-results">
                            No recorded order documents in the selected purchase period.
                        </p>
                    )}
                </div>
            </section>
            {months.length > 0 && (
                <section className="card table-card">
                    <div className="card-heading">
                        <div>
                            <h2>Monthly order document activity</h2>
                            <p>Grouped by document date.</p>
                        </div>
                    </div>
                    <div className="table-scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Month</th>
                                    <th>Documents</th>
                                    <th>Known pretax subtotal</th>
                                </tr>
                            </thead>
                            <tbody>
                                {months.map((row) => (
                                    <tr key={row.month}>
                                        <th scope="row">{monthLabel(row.month)}</th>
                                        <td>{count(row.orderDocumentCount)}</td>
                                        <td>{currency(row.orderDocumentSubtotal)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}
        </>
    );
}

function BreakdownTable({
    title,
    rows,
    unavailable,
}: {
    title: string;
    rows: AviateReport["agency"];
    unavailable: boolean;
}) {
    const [limit, setLimit] = useState(100);
    return (
        <section className="card table-card">
            <div className="card-heading">
                <div>
                    <h2>{title}</h2>
                    <p>
                        Creation, award and purchase totals use their respective selected periods.
                    </p>
                </div>
            </div>
            <div className="table-scroll">
                <table>
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Opportunities</th>
                            <th>Open</th>
                            <th>Cohort wins</th>
                            <th>Win rate</th>
                            <th>Quoted value</th>
                            <th>Awards received</th>
                            <th>Order value</th>
                            <th>Profit</th>
                            <th>Weighted margin</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.slice(0, limit).map((row) => (
                            <tr key={row.name}>
                                <th scope="row">{row.name}</th>
                                <td>{count(row.total)}</td>
                                <td>{count(row.counts.open)}</td>
                                <td>{count(unavailable ? null : row.counts.awarded)}</td>
                                <td>{percent(row.winRate)}</td>
                                <td>{currency(row.quotedValue)}</td>
                                <td>{count(unavailable ? null : row.awards)}</td>
                                <td>{currency(unavailable ? null : row.orderValue)}</td>
                                <td>{currency(unavailable ? null : row.profit)}</td>
                                <td>{percent(row.weightedMargin)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {rows.length === 0 && (
                    <p className="no-results">No records in the selected periods.</p>
                )}
            </div>
            {rows.length > limit && (
                <button
                    className="secondary show-quotes"
                    onClick={() => setLimit((value) => value + 100)}
                >
                    Show more
                </button>
            )}
        </section>
    );
}
