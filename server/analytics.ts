export const statuses = ["won", "lost", "open", "passed", "unclassified"] as const;
export type Status = (typeof statuses)[number];
export type DataMode = "demo" | "quotewerks";
export type Opportunity = {
    id: string;
    quoteNo: string;
    specialist: string;
    customer: string;
    status: Status;
    quoteDate: string;
    valueCents: number;
    profitCents: number;
    sourceStatus?: string;
};
export function summarize(rows: Opportunity[]) {
    const counts = { won: 0, lost: 0, open: 0, passed: 0, unclassified: 0 };
    let quoted = 0,
        awarded = 0,
        profit = 0,
        pipeline = 0;
    for (const row of rows) {
        counts[row.status]++;
        if (row.status !== "passed" && row.status !== "unclassified") {
            quoted += row.valueCents;
        }
        if (row.status === "won") {
            awarded += row.valueCents;
            profit += row.profitCents;
        }
        if (row.status === "open") {
            pipeline += row.valueCents;
        }
    }
    const decided = counts.won + counts.lost;
    return {
        counts,
        total: rows.length,
        submitted: rows.length - counts.passed - counts.unclassified,
        quoted,
        awarded,
        profit,
        pipeline,
        winRate: decided ? counts.won / decided : null,
    };
}
export function buildAnalytics(
    rows: Opportunity[],
    from: string,
    to: string,
    mode: DataMode = "demo",
    availableThrough: string | null = null,
) {
    const filtered = rows.filter((r) => r.quoteDate >= from && r.quoteDate <= to);
    const people = [...new Set(rows.map((r) => r.specialist))].sort();
    const months = [...new Set(filtered.map((r) => r.quoteDate.slice(0, 7)))].sort();
    return {
        mode,
        from,
        to,
        availableThrough,
        summary: summarize(filtered),
        specialists: people.map((name) => ({
            name,
            ...summarize(filtered.filter((r) => r.specialist === name)),
        })),
        trend: months.map((month) => ({
            month,
            ...summarize(filtered.filter((r) => r.quoteDate.startsWith(month))).counts,
        })),
        quotes: filtered.sort(
            (a, b) => b.quoteDate.localeCompare(a.quoteDate) || a.id.localeCompare(b.id),
        ),
    };
}
export type Analytics = ReturnType<typeof buildAnalytics>;
