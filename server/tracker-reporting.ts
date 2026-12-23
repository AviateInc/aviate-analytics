import { parseFileNumber, type Outcome, type ReportDocument } from "./aviate-reporting";

type TrackerQuote = {
    id: string;
    number: string;
    status: string;
    color: string;
    sourcesSought: string;
    received: string;
};

type TrackerOrder = {
    channel: string;
    id: string;
    quoteNumber: string;
    number: string;
    invoice: string;
    status: string;
    workflow: string;
    received: string;
    cancelled: string;
};

export type TrackerSnapshot = {
    imported_at: Date;
    quotes: TrackerQuote[];
    orders: TrackerOrder[];
};

export type TrackerQuoteEvidence = { status: string; outcome: Outcome | null };
export type TrackerOrderEvidence =
    | { kind: "review" | "cancelled"; reason: string }
    | { kind: "confirmed"; received: string; purchase: number; invoice: string | null };

const normalized = (value: string) => value.trim().toUpperCase();
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-01-01";
const cancelled = new Set(["CANCELED", "CANCELLED", "VOID", "VOIDED"]);
const awarded = new Set(["AWARDED", "ORDERED", "BILLED", "PAID", "CLOSED"]);
const quoteOutcomes = new Map<string, Outcome>([
    ["INITIATED", "open"],
    ["PENDING", "open"],
    ["SUBMITTED", "approved"],
    ["DROPPED", "dropped"],
    ["AWARDED", "review"],
]);

function add<T>(index: Map<string, T[]>, key: string, value: T) {
    const group = index.get(key) ?? [];
    group.push(value);
    index.set(key, group);
}

function quoteEvidence(row: TrackerQuote): TrackerQuoteEvidence {
    const status = normalized(row.status);
    const sourcesSought =
        ["1", "YES", "TRUE"].includes(normalized(row.sourcesSought)) ||
        (status === "SOURCED" && normalized(row.color) === "PURPLE");
    return {
        status: row.status.trim(),
        outcome:
            status !== "AWARDED" && sourcesSought
                ? "sourcesSought"
                : (quoteOutcomes.get(status) ?? null),
    };
}

function orderEvidence(rows: TrackerOrder[], purchase: number, asOf: string): TrackerOrderEvidence {
    if (
        rows.some((row) =>
            date(row.cancelled)
                ? row.cancelled <= asOf
                : [row.status, row.workflow].some((status) => cancelled.has(normalized(status))),
        )
    ) {
        return { kind: "cancelled", reason: "Tracker marks the purchase canceled" };
    }

    const receipts = rows.filter(
        (row) =>
            date(row.received) &&
            (awarded.has(normalized(row.workflow)) ||
                (date(row.cancelled) && row.cancelled > asOf)),
    );
    const dates = new Set(receipts.map((row) => row.received));
    const invoices = new Set(rows.map((row) => normalized(row.invoice)).filter(Boolean));
    if (dates.size === 1 && invoices.size <= 1) {
        const receipt = receipts[0];
        return {
            kind: "confirmed",
            received: receipt.received,
            purchase,
            invoice: [...invoices][0] ?? null,
        };
    }
    return {
        kind: "review",
        reason:
            dates.size > 1 || invoices.size > 1
                ? "Tracker has conflicting records for this purchase"
                : "Tracker has no usable purchase-order receipt for this purchase",
    };
}

export function reconcileTracker(
    documents: ReportDocument[],
    snapshot: TrackerSnapshot,
    asOf: string,
) {
    const quotes = new Map<string, { revision: number; evidence: TrackerQuoteEvidence }[]>();
    for (const row of snapshot.quotes) {
        const file = parseFileNumber(row.number);
        if (file && (!date(row.received) || row.received <= asOf)) {
            add(quotes, file.base, { revision: file.revision, evidence: quoteEvidence(row) });
        }
    }

    const orders = new Map<string, TrackerOrder[]>();
    for (const row of snapshot.orders) {
        const quote = parseFileNumber(row.quoteNumber);
        const order = parseFileNumber(row.number);
        if (quote && order?.base === quote.base) {
            add(orders, `${order.base}:${order.purchase ?? 1}`, row);
        }
    }

    const matched = new Set<TrackerOrder>();
    const rows = documents.map((row): ReportDocument => {
        const file =
            parseFileNumber(row.number) ??
            (!row.number.trim() ? parseFileNumber(row.revisionMaster) : null);
        if (!file) {
            return row;
        }
        if (normalized(row.type) === "QUOTE") {
            const group = quotes.get(file.base) ?? [];
            const sameRevision = group.filter((quote) => quote.revision === file.revision);
            const candidates = sameRevision.length ? sameRevision : group;
            const statuses = new Set(candidates.map((quote) => quote.evidence.outcome));
            const trackerQuote =
                statuses.size <= 1
                    ? candidates[0]?.evidence
                    : { status: "Conflicting Tracker statuses", outcome: "review" as const };
            return { ...row, trackerQuote };
        }
        if (row.superseded || normalized(row.type) !== "ORDER") {
            return row;
        }

        const purchase = file.purchase ?? 1;
        const group = orders.get(`${file.base}:${purchase}`) ?? [];
        const invoices = new Set(group.map((order) => normalized(order.invoice)).filter(Boolean));
        if (invoices.size > 1) {
            return {
                ...row,
                trackerOrder: {
                    kind: "review",
                    reason: "Tracker has multiple invoices for this purchase",
                },
            };
        }
        const candidates = file.invoice
            ? group.filter((order) => [file.invoice, ""].includes(normalized(order.invoice)))
            : group;
        if (!candidates.length) {
            if (!group.length && normalized(row.status) === "ORDER") {
                return row;
            }
            return {
                ...row,
                trackerOrder: {
                    kind: "review",
                    reason: group.length
                        ? "Tracker and QuoteWerks invoice numbers disagree"
                        : "No Tracker order matches this QuoteWerks file and purchase",
                },
            };
        }
        for (const order of candidates) {
            matched.add(order);
        }
        return { ...row, trackerOrder: orderEvidence(candidates, purchase, asOf) };
    });

    const unmatched = snapshot.orders.filter(
        (row) =>
            !matched.has(row) &&
            (!date(row.received) || row.received <= asOf) &&
            (!date(row.cancelled) || row.cancelled > asOf),
    );
    return {
        rows,
        tracker: {
            importedAt: snapshot.imported_at.toISOString(),
            unmatchedOrders: unmatched.length,
            exceptions: unmatched.slice(0, 25).map((row) => ({
                id: `${row.channel}:${row.id}`,
                number: row.number || row.quoteNumber,
                status: row.workflow || row.status,
                reason: "No corroborating QuoteWerks order for this Tracker record",
            })),
        },
    };
}

export type TrackerReport = ReturnType<typeof reconcileTracker>["tracker"];
