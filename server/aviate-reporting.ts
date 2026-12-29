import type {
    TrackerOrderEvidence,
    TrackerQuoteEvidence,
    TrackerReport,
} from "./tracker-reporting";
import { snapshotStatus } from "./refresh-status";
import { documentedOrderAdjustments } from "./order-adjustments";

export type DateRange = { from: string; to: string };

export type ReportPeriods = {
    cohort: DateRange;
    awards: DateRange;
    purchases: DateRange;
    asOf: string;
};

export type ReportDocument = {
    id: string;
    number: string;
    type: string;
    status: string;
    date: string | null;
    created: string | null;
    expires: string | null;
    modified: string | null;
    superseded: boolean;
    revisionMaster: string;
    rep: string;
    preparedBy: string;
    agency: string;
    contact: string;
    subtotal: number | null;
    profit: number | null;
    trackerQuote?: TrackerQuoteEvidence;
    trackerOrder?: TrackerOrderEvidence;
    trackerFile?: FileNumber;
};

type FileNumber = {
    base: string;
    invoice: string | null;
    revision: number;
    purchase: number | null;
};

type Document = ReportDocument & { file: FileNumber };

export const outcomes = [
    "open",
    "approved",
    "sourcesSought",
    "awarded",
    "dead",
    "expired",
    "withdrawn",
    "review",
] as const;

export type Outcome = (typeof outcomes)[number];

const docStatuses = {
    open: "Open",
    approved: "Approved / Submitted",
    sourcesSought: "Sources Sought",
    awarded: "Order",
    dead: "Dead",
    expired: "Timed-out loss",
    withdrawn: "Withdrawn",
    review: "Needs review",
} as const satisfies Record<Outcome, string>;

export function parseFileNumber(input: string): FileNumber | null {
    const match =
        /^(?:(\d{4})[\s-]+)?([QWFG])(\d{2})(\d{3})\s*-\s*(\d+)(?:[\s-]*([ABC]))?(.*)$/.exec(
            input.trim().toUpperCase(),
        );
    if (!match) {
        return null;
    }

    const [, invoice, prefix, year, ordinal, sequence, variant, tail] = match;
    const yearNumber = 2000 + Number(year);
    const days = (Date.UTC(yearNumber + 1, 0, 1) - Date.UTC(yearNumber, 0, 1)) / 86_400_000;

    if (Number(ordinal) < 1 || Number(ordinal) > days) {
        return null;
    }

    let revision = 0;
    let purchase: number | null = null;
    let remainder = tail;

    while (remainder) {
        const modifier = /^[\s-]*(REV|R|P)[\s-]*(\d+)/.exec(remainder);
        if (!modifier) {
            return null;
        }

        const value = Number(modifier[2]);
        if (!Number.isSafeInteger(value) || value < 1) {
            return null;
        }

        if (modifier[1] === "P") {
            if (purchase !== null) {
                return null;
            }
            purchase = value;
        } else {
            if (revision) {
                return null;
            }
            revision = value;
        }

        remainder = remainder.slice(modifier[0].length);
    }

    return {
        base: `${prefix}${year}${ordinal}-${sequence}${variant ?? ""}`,
        invoice: invoice ?? null,
        revision,
        purchase,
    };
}

type Transaction = {
    base: string;
    number: string;
    sourceStatus: string;
    invoice: string | null;
    purchase: number | null;
    date: string | null;
    dateSource?: "Tracker PO receipt";
    value: number | null;
    profit: number | null;
    rep: string;
    isAward: boolean;
};

type Opportunity = {
    base: string;
    quote: Document | null;
    original: Document | null;
    created: string | null;
    agency: string;
    contact: string;
    outcome: Outcome;
    agedOpen: { since: string; days: number } | null;
    transactions: Transaction[];
};

type SourceException = {
    id: string;
    number: string;
    status: string;
    reason: string;
    source: "QuoteWerks" | "Tracker";
    date: string | null;
    relatedDocument?: string | null;
    subtotals?: { quoteWerks: number; tracker: number };
};

const cancelled = new Set(["CANCELLED", "CANCELED", "VOID", "VOIDED"]);
const withdrawn = new Set(["PASSED", "NO BID", "NO-BID"]);
const sourcesSought = new Set(["PURPLE", "SOURCES SOUGHT", "SOURCES-SOUGHT"]);
const approved = new Set(["BLUE", "APPROVED", "SUBMITTED", "APPROVED / SUBMITTED", "QUOTED"]);
const pendingOrder = new Set([
    "DRAFT",
    "QUOTE",
    "QUOTED",
    "APPROVED",
    "SUBMITTED",
    "APPROVED / SUBMITTED",
    "SUBMITTAL",
]);
const isDead = (status: string) =>
    ["GRAY", "GREY", "DEAD", "LOST"].includes(status) || /^DEAD L[1-4]$/.test(status);
const statusOf = (doc: Pick<ReportDocument, "status">) => doc.status.trim().toUpperCase();
const typeOf = (doc: Pick<ReportDocument, "type">) => doc.type.trim().toUpperCase();

export function isEligibleOrderDocument(
    doc: Pick<ReportDocument, "type" | "status" | "superseded" | "trackerOrder">,
) {
    const status = statusOf(doc);
    return (
        typeOf(doc) === "ORDER" &&
        !doc.superseded &&
        (!doc.trackerOrder || doc.trackerOrder.kind === "confirmed") &&
        !cancelled.has(status) &&
        !withdrawn.has(status) &&
        !pendingOrder.has(status) &&
        !sourcesSought.has(status) &&
        !isDead(status)
    );
}

const label = (value: string) => value.trim() || "Unassigned";
const validDate = (value: string | null) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-01-01" ? value : null;
const beforeCutoff = (date: string | null, asOf: string) => date === null || date <= asOf;
const inRange = (date: string | null, range: DateRange) =>
    date !== null && date >= range.from && date <= range.to;
const daysBetween = (start: string, end: string) =>
    (Date.parse(end) - Date.parse(start)) / 86_400_000;
const compareDate = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "");
const effectiveDate = (doc: ReportDocument) => validDate(doc.date) ?? validDate(doc.created);
export const orderDate = (doc: ReportDocument) =>
    doc.trackerOrder?.kind === "confirmed" ? doc.trackerOrder.received : validDate(doc.date);
const byRecency = (a: Document, b: Document) =>
    compareDate(b.modified, a.modified) ||
    compareDate(effectiveDate(b), effectiveDate(a)) ||
    b.file.revision - a.file.revision ||
    b.id.localeCompare(a.id, "en", { numeric: true });

function chooseOutcome(
    quote: Document | null,
    transactions: Transaction[],
    unconfirmedOrder: boolean,
    asOf: string,
): Outcome {
    if (transactions.some((order) => order.isAward)) {
        return "awarded";
    }

    if (!quote) {
        return "review";
    }

    const status = statusOf(quote);
    const trackerOutcome = quote.trackerQuote?.outcome;

    if (trackerOutcome === "sourcesSought" || (!trackerOutcome && sourcesSought.has(status))) {
        return "sourcesSought";
    }

    if (trackerOutcome === "dead") {
        return "dead";
    }

    if (cancelled.has(status) || withdrawn.has(status)) {
        return "withdrawn";
    }

    if (unconfirmedOrder || transactions.length > 0 || trackerOutcome === "review") {
        return "review";
    }

    if (!trackerOutcome && isDead(status)) {
        return "dead";
    }

    const isApproved = trackerOutcome === "approved" || (!trackerOutcome && approved.has(status));

    if (!isApproved && trackerOutcome !== "open" && !["OPEN", "YELLOW"].includes(status)) {
        return "review";
    }

    const date = validDate(quote.date);
    const expiration = validDate(quote.expires);
    const limit = expiration && (!date || expiration >= date) ? expiration : date;

    if (!limit) {
        return "review";
    }

    if (daysBetween(limit, asOf) >= 60) {
        return "expired";
    }

    return isApproved ? "approved" : "open";
}

function groupOrders(
    orders: Document[],
    base: string,
    invoiceConflicts: Set<string>,
    diagnostics: Diagnostics,
): Transaction[] {
    const latest = new Map<
        string,
        { order: Document; invoice: string | null; purchase: number | null }
    >();
    const explicitInvoices = new Map<number, Set<string>>();
    const invoicePurchases = new Map<string, Set<number>>();
    for (const order of orders) {
        const { invoice, purchase } = order.file;
        if (order.superseded || order.trackerOrder || !invoice || purchase === null) {
            continue;
        }
        const purchases = invoicePurchases.get(invoice) ?? new Set<number>();
        purchases.add(purchase);
        invoicePurchases.set(invoice, purchases);
    }

    for (const order of orders) {
        if (order.superseded || order.trackerOrder || !order.file.invoice) {
            continue;
        }
        const purchases = invoicePurchases.get(order.file.invoice);
        const slot = order.file.purchase ?? (purchases?.size === 1 ? [...purchases][0] : 1);
        const invoices = explicitInvoices.get(slot) ?? new Set<string>();
        invoices.add(order.file.invoice);
        explicitInvoices.set(slot, invoices);
    }

    for (const order of orders.sort(byRecency)) {
        if (order.superseded) {
            continue;
        }
        if (order.trackerOrder) {
            if (order.trackerOrder.kind === "confirmed" && isEligibleOrderDocument(order)) {
                const { purchase, invoice } = order.trackerOrder;
                const key = `tracker:${purchase}`;
                if (latest.has(key)) {
                    diagnostics.duplicateOrderRecords++;
                } else {
                    latest.set(key, { order, invoice: invoice ?? order.file.invoice, purchase });
                }
            }
            continue;
        }
        const slot = order.file.purchase ?? 1;
        const invoices = explicitInvoices.get(slot);
        if (!order.file.invoice && invoices && invoices.size > 1) {
            diagnostics.ambiguousTransactions++;
            continue;
        }
        const invoice = order.file.invoice ?? (invoices?.size === 1 ? [...invoices][0] : null);
        if (invoice && invoiceConflicts.has(invoice)) {
            continue;
        }
        const purchases = invoice ? invoicePurchases.get(invoice) : undefined;
        if (purchases && purchases.size > 1) {
            diagnostics.ambiguousTransactions++;
            continue;
        }
        const purchase = order.file.purchase ?? (purchases?.size === 1 ? [...purchases][0] : null);
        const key = invoice ? `invoice:${invoice}` : `purchase:${slot}`;
        if (latest.has(key)) {
            diagnostics.duplicateOrderRecords++;
        } else {
            latest.set(key, { order, invoice, purchase });
        }
    }

    const transactions: Transaction[] = [];

    for (const { order, invoice, purchase } of latest.values()) {
        if (!isEligibleOrderDocument(order)) {
            continue;
        }

        const date = orderDate(order);

        if (!date) {
            diagnostics.undatedOrders++;
        }

        transactions.push({
            base,
            number: order.number,
            sourceStatus: order.status,
            invoice,
            purchase,
            date,
            ...(order.trackerOrder?.kind === "confirmed"
                ? { dateSource: "Tracker PO receipt" as const }
                : {}),
            value: order.subtotal,
            profit: order.profit,
            rep: label(order.rep),
            isAward: false,
        });
    }

    transactions.sort(
        (a, b) =>
            compareDate(a.date ?? "9999-12-31", b.date ?? "9999-12-31") ||
            (a.purchase ?? 1) - (b.purchase ?? 1),
    );

    const award = transactions.find((order) => (order.purchase ?? 1) === 1);

    if (award) {
        award.isAward = true;
    } else if (transactions.length) {
        diagnostics.followOnWithoutAward++;
    }

    return transactions;
}

type Diagnostics = {
    unsupportedFiles: number;
    conflictingMasters: number;
    legacyOrderTypes: number;
    exactOrderStatuses: number;
    inferredOrderDocuments: number;
    eligibleOrderDocuments: number;
    orderDocumentsAwaitingReview: number;
    conflictingInvoices: number;
    ambiguousTransactions: number;
    duplicateOrderRecords: number;
    undatedOrders: number;
    followOnWithoutAward: number;
    missingCohortDates: number;
    creationDateFallbacks: number;
    trackerConfirmedOrders: number;
    trackerCancelledOrders: number;
    trackerOrdersForReview: number;
    trackerLegacyInvoices: number;
    trackerRecoveredPurchases: number;
    trackerSharedInvoiceMatches: number;
    trackerSubtotalMismatches: number;
};

export function buildAviateReport(
    rows: ReportDocument[],
    periods: ReportPeriods,
    management: boolean,
    importedAt: string | null,
    tracker?: TrackerReport,
    now = new Date(),
) {
    const diagnostics: Diagnostics = {
        unsupportedFiles: 0,
        conflictingMasters: 0,
        legacyOrderTypes: 0,
        exactOrderStatuses: 0,
        inferredOrderDocuments: 0,
        eligibleOrderDocuments: 0,
        orderDocumentsAwaitingReview: 0,
        conflictingInvoices: 0,
        ambiguousTransactions: 0,
        duplicateOrderRecords: 0,
        undatedOrders: 0,
        followOnWithoutAward: 0,
        missingCohortDates: 0,
        creationDateFallbacks: 0,
        trackerConfirmedOrders: 0,
        trackerCancelledOrders: 0,
        trackerOrdersForReview: 0,
        trackerLegacyInvoices: 0,
        trackerRecoveredPurchases: 0,
        trackerSharedInvoiceMatches: 0,
        trackerSubtotalMismatches: 0,
    };

    const groups = new Map<string, { quotes: Document[]; orders: Document[] }>();
    const invoiceOwners = new Map<string, string>();
    const conflictingInvoices = new Set<string>();
    const orderDocuments: ReportDocument[] = [];
    const issueGroups = new Map<string, SourceException[]>();

    function flag(row: ReportDocument, reason: string, subtotals?: SourceException["subtotals"]) {
        const records = issueGroups.get(reason) ?? [];

        if (management || records.length < 25) {
            records.push({
                id: row.id,
                number: row.number,
                status: row.status,
                reason,
                source: "QuoteWerks",
                date: row.date,
                ...(management && subtotals ? { subtotals } : {}),
            });
        }

        issueGroups.set(reason, records);
    }

    let coverage: string | null = null;

    for (const row of rows) {
        const type = typeOf(row);
        const status = statusOf(row);

        if (type !== "QUOTE" && type !== "ORDER") {
            continue;
        }

        const recordedDate = validDate(row.date);
        if (
            type === "ORDER" &&
            !row.superseded &&
            !cancelled.has(status) &&
            beforeCutoff(recordedDate, periods.asOf) &&
            inRange(recordedDate, periods.purchases)
        ) {
            orderDocuments.push(row);
        }

        const date =
            type === "QUOTE"
                ? (validDate(row.created) ?? effectiveDate(row))
                : (orderDate(row) ?? effectiveDate(row));

        if (!beforeCutoff(date, periods.asOf)) {
            continue;
        }

        if (date && (!coverage || date > coverage)) {
            coverage = date;
        }

        if (row.trackerOrder?.kind === "confirmed" && isEligibleOrderDocument(row)) {
            diagnostics.trackerConfirmedOrders++;
            const trackerSubtotal = row.trackerOrder.subtotal;
            if (row.subtotal && trackerSubtotal !== undefined && row.subtotal !== trackerSubtotal) {
                diagnostics.trackerSubtotalMismatches++;
                flag(row, "Tracker and QuoteWerks pretax subtotals differ", {
                    quoteWerks: row.subtotal,
                    tracker: trackerSubtotal,
                });
            }
            if (row.trackerOrder.match === "legacy invoice") {
                diagnostics.trackerLegacyInvoices++;
            }

            if (row.trackerOrder.match === "purchase recovered from invoice") {
                diagnostics.trackerRecoveredPurchases++;
            }
            if (row.trackerOrder.match === "shared invoice receipt and subtotal") {
                diagnostics.trackerSharedInvoiceMatches++;
            }
        } else if (row.trackerOrder?.kind === "cancelled") {
            diagnostics.trackerCancelledOrders++;
            flag(row, row.trackerOrder.reason);
        } else if (row.trackerOrder?.kind === "review") {
            diagnostics.trackerOrdersForReview++;
            flag(row, row.trackerOrder.reason);
        }

        if (status === "ORDER") {
            diagnostics.exactOrderStatuses++;
        }

        if (type === "ORDER" && status !== "ORDER" && !cancelled.has(status)) {
            diagnostics.legacyOrderTypes++;
        }

        const eligibleOrder = isEligibleOrderDocument(row);

        if (eligibleOrder) {
            diagnostics.eligibleOrderDocuments++;

            if (status !== "ORDER") {
                diagnostics.inferredOrderDocuments++;
            }
        } else if (type === "ORDER" && !row.superseded && !cancelled.has(status)) {
            diagnostics.orderDocumentsAwaitingReview++;
            if (!row.trackerOrder || row.trackerOrder.kind === "confirmed") {
                flag(row, "Order document has a pending or adverse source status");
            }
        }

        const parsed = row.trackerFile ?? parseFileNumber(row.number);
        const master = parseFileNumber(row.revisionMaster);

        if (parsed && master && master.base !== parsed.base) {
            diagnostics.conflictingMasters++;
            flag(row, "Revision reference points to a different file");
        }

        const file = parsed ?? (!row.number.trim() ? master : null);

        if (!file) {
            diagnostics.unsupportedFiles++;
            flag(row, "Unsupported file number");
            continue;
        }

        const document: Document = { ...row, file };
        const group = groups.get(file.base) ?? { quotes: [], orders: [] };
        groups.set(file.base, group);

        if (type === "ORDER") {
            group.orders.push(document);
            if (file.invoice && !row.superseded && (eligibleOrder || cancelled.has(status))) {
                const owner = invoiceOwners.get(file.invoice);

                if (owner && owner !== file.base) {
                    conflictingInvoices.add(file.invoice);
                } else {
                    invoiceOwners.set(file.invoice, file.base);
                }
            }
        }

        if (type === "QUOTE" && (file.purchase ?? 1) === 1 && !file.invoice) {
            group.quotes.push(document);
        }
    }

    diagnostics.conflictingInvoices = conflictingInvoices.size;

    const opportunities: Opportunity[] = [];

    for (const [base, group] of groups) {
        const quotes = group.quotes.sort(
            (a, b) =>
                a.file.revision - b.file.revision ||
                compareDate(
                    validDate(a.created) ?? effectiveDate(a) ?? "9999-12-31",
                    validDate(b.created) ?? effectiveDate(b) ?? "9999-12-31",
                ) ||
                a.id.localeCompare(b.id, "en", { numeric: true }),
        );

        const original = quotes.find((quote) => quote.file.revision === 0) ?? null;
        const current =
            quotes
                .filter((quote) => !quote.superseded)
                .sort((a, b) => b.file.revision - a.file.revision || byRecency(a, b))[0] ?? null;
        const origin = original ?? quotes[0];
        const created = origin ? (validDate(origin.created) ?? validDate(origin.date)) : null;

        if (origin && !validDate(origin.created) && created) {
            diagnostics.creationDateFallbacks++;
        }

        if (current && !created) {
            diagnostics.missingCohortDates++;
            flag(current, "Missing cohort date");
        }

        for (const order of group.orders) {
            if (
                order.file.invoice &&
                conflictingInvoices.has(order.file.invoice) &&
                !order.trackerOrder
            ) {
                flag(order, "Invoice appears on multiple files");
            }

            if (isEligibleOrderDocument(order) && !orderDate(order)) {
                flag(order, "Missing award or purchase date");
            }
        }

        const hasEligibleOrder = group.orders.some(isEligibleOrderDocument);
        const transactions = hasEligibleOrder
            ? groupOrders(group.orders, base, conflictingInvoices, diagnostics)
            : [];

        if (!current && !transactions.length) {
            continue;
        }

        const unconfirmedOrder =
            (hasEligibleOrder && !transactions.length) ||
            group.orders.some(
                (doc) =>
                    !doc.superseded &&
                    !cancelled.has(statusOf(doc)) &&
                    doc.trackerOrder?.kind !== "cancelled" &&
                    !isEligibleOrderDocument(doc),
            );

        const outcome = chooseOutcome(current, transactions, unconfirmedOrder, periods.asOf);
        const openDate = created ?? (current ? effectiveDate(current) : null);
        const sourceOpen =
            current &&
            (current.trackerQuote?.outcome
                ? current.trackerQuote.outcome === "open"
                : ["OPEN", "YELLOW"].includes(statusOf(current)));
        const daysOpen = openDate ? daysBetween(openDate, periods.asOf) : 0;

        opportunities.push({
            base,
            quote: current,
            original,
            created,
            agency:
                (origin?.agency || current?.agency || group.orders[0]?.agency)?.trim() ||
                "Unknown agency",
            contact:
                (origin?.contact || current?.contact || group.orders[0]?.contact)?.trim() ||
                "Unknown contact",
            outcome,
            agedOpen:
                outcome !== "awarded" && sourceOpen && openDate && daysOpen > 30
                    ? { since: openDate, days: daysOpen }
                    : null,
            transactions,
        });
    }

    const cohort = opportunities.filter(
        (opportunity) => opportunity.quote && inRange(opportunity.created, periods.cohort),
    );

    const awards = opportunities.flatMap((opportunity) =>
        opportunity.transactions.filter(
            (order) => order.isAward && inRange(order.date, periods.awards),
        ),
    );

    const purchases = opportunities.flatMap((opportunity) =>
        opportunity.transactions.filter((order) => inRange(order.date, periods.purchases)),
    );

    const evidenceUnavailable =
        diagnostics.eligibleOrderDocuments > 0 &&
        !opportunities.some((row) => row.transactions.length > 0);

    const cohortSummary = summarizeCohort(cohort, evidenceUnavailable);
    const finance = summarizePurchases(purchases);
    const agency = breakdown(
        opportunities,
        cohort,
        awards,
        purchases,
        (row) => row.agency,
        evidenceUnavailable,
    );

    const staff = management
        ? staffBreakdown(
              opportunities,
              { cohort, assigned: cohort, awards, purchases, orderDocuments },
              evidenceUnavailable,
          )
        : null;

    const contacts = management
        ? breakdown(
              opportunities,
              cohort,
              awards,
              purchases,
              (row) => `${row.agency} / ${row.contact}`,
              evidenceUnavailable,
          )
        : [];
    const exceptions: SourceException[] = [
        ...[...issueGroups.values()].flat(),
        ...(tracker?.exceptions ?? []),
    ];

    return {
        periods,
        coverage,
        importedAt,
        refreshStatus: {
            quoteWerks: snapshotStatus(importedAt, "quoteWerks", now),
            tracker: snapshotStatus(tracker?.importedAt ?? null, "tracker", now),
        },
        tracker: tracker
            ? { importedAt: tracker.importedAt, unmatchedOrders: tracker.unmatchedOrders }
            : null,
        evidenceUnavailable,
        diagnostics,
        exceptions,
        documentedOrderAdjustments: management
            ? documentedOrderAdjustments.filter((entry) => entry.documentedOn <= periods.asOf)
            : [],
        cohort: cohortSummary,
        awards: awards.length,
        finance,
        recordedOrders: summarizeRecordedOrders(orderDocuments),
        agedOpenWorkload: opportunities
            .flatMap(({ agedOpen, quote, base, agency, outcome }) =>
                agedOpen && quote
                    ? [
                          {
                              base,
                              number: quote.number,
                              agency,
                              outcome,
                              docStatus: docStatuses[outcome],
                              sourceStatus: quote.status,
                              trackerStatus: quote.trackerQuote?.status || null,
                              value: quote.subtotal,
                              ...agedOpen,
                              ...(management ? { assignedRep: label(quote.rep) } : {}),
                          },
                      ]
                    : [],
            )
            .sort((a, b) => b.days - a.days || a.base.localeCompare(b.base)),
        agency,
        staff,
        contacts,
        monthly: monthlyActivity(
            { cohort, assigned: cohort, awards, purchases, orderDocuments },
            evidenceUnavailable,
        ),
        quotes: cohort
            .sort((a, b) => compareDate(b.created, a.created) || a.base.localeCompare(b.base))
            .map((row) => {
                const award = row.transactions.find((order) => order.isAward);
                return {
                    base: row.base,
                    number: row.quote!.number,
                    agency: row.agency,
                    created: row.created!,
                    outcome: row.outcome,
                    docStatus: docStatuses[row.outcome],
                    sourceStatus: row.quote!.status,
                    trackerStatus: row.quote!.trackerQuote?.status || null,
                    awardDocument: award
                        ? {
                              number: award.number,
                              date: award.date,
                              sourceStatus: award.sourceStatus,
                              ...(award.dateSource ? { dateSource: award.dateSource } : {}),
                          }
                        : null,
                    value: row.quote!.subtotal,
                    agedOpen: Boolean(row.agedOpen),
                    ...(management
                        ? {
                              originalRep: label(row.original?.rep ?? ""),
                              assignedRep: label(row.quote!.rep),
                              preparedBy: label(row.original?.preparedBy ?? ""),
                          }
                        : {}),
                };
            }),
        bpas: opportunities
            .filter(
                (row) =>
                    row.transactions.length > 1 ||
                    row.transactions.some((order) => (order.purchase ?? 1) > 1),
            )
            .filter((row) =>
                row.transactions.some((order) => inRange(order.date, periods.purchases)),
            )
            .map((row) => ({
                base: row.base,
                agency: row.agency,
                ...summarizePurchases(row.transactions),
                ...(management ? { originalRep: label(row.original?.rep ?? "") } : {}),
                transactions: row.transactions.map(({ rep, ...order }) =>
                    management ? { ...order, rep } : order,
                ),
            })),
    };
}

type CohortSummary = ReturnType<typeof summarizeCohort>;
type FinanceSummary = ReturnType<typeof summarizePurchases>;
type Activity = {
    cohort: Opportunity[];
    assigned: Opportunity[];
    awards: Transaction[];
    purchases: Transaction[];
    orderDocuments: ReportDocument[];
};

function activityFor(groups: Map<string, Activity>, key: string) {
    let activity = groups.get(key);

    if (!activity) {
        activity = { cohort: [], assigned: [], awards: [], purchases: [], orderDocuments: [] };
        groups.set(key, activity);
    }

    return activity;
}

function summarizeWorkload(assigned: Opportunity[]) {
    let assignedOpen = 0;
    let assignedAgedOpen = 0;
    for (const quote of assigned) {
        if (quote.outcome === "open" || quote.outcome === "approved") {
            assignedOpen++;
        }
        if (quote.agedOpen) {
            assignedAgedOpen++;
        }
    }
    return { assigned: assigned.length, assignedOpen, assignedAgedOpen };
}

function summarizeCohort(rows: Opportunity[], evidenceUnavailable: boolean) {
    const counts = Object.fromEntries(outcomes.map((outcome) => [outcome, 0])) as Record<
        Outcome,
        number
    >;

    let quotedValue = 0;
    let agedOpen = 0;
    let missingQuoteValues = 0;

    for (const row of rows) {
        counts[row.outcome]++;

        if (row.agedOpen) {
            agedOpen++;
        }

        if (!["review", "withdrawn", "sourcesSought"].includes(row.outcome)) {
            if (row.quote?.subtotal == null) {
                missingQuoteValues++;
            } else {
                quotedValue += row.quote.subtotal;
            }
        }
    }

    const losses = counts.dead + counts.expired;
    const decided = counts.awarded + losses;
    const eligible = decided + counts.open + counts.approved;

    return {
        total: rows.length,
        counts,
        eligible,
        losses,
        decided,
        quotedValue,
        missingQuoteValues,
        agedOpen,
        winRate: !evidenceUnavailable && eligible ? counts.awarded / eligible : null,
        decidedWinRate: !evidenceUnavailable && decided ? counts.awarded / decided : null,
    };
}

function summarizePurchases(rows: Transaction[]) {
    let orderValue = 0;
    let profit = 0;
    let marginValue = 0;
    let marginProfit = 0;
    let ratioTotal = 0;
    let marginCount = 0;
    let missingValues = 0;
    let missingProfit = 0;

    for (const row of rows) {
        if (row.value === null) {
            missingValues++;
        } else {
            orderValue += row.value;
        }

        if (row.profit === null) {
            missingProfit++;
        } else {
            profit += row.profit;
        }

        if (row.value !== null && row.value > 0 && row.profit !== null) {
            marginValue += row.value;
            marginProfit += row.profit;
            ratioTotal += row.profit / row.value;
            marginCount++;
        }
    }

    return {
        purchases: rows.length,
        orderValue,
        profit,
        missingValues,
        missingProfit,
        weightedMargin: marginValue > 0 ? marginProfit / marginValue : null,
        averageMargin: marginCount ? ratioTotal / marginCount : null,
    };
}

function summarizeOrderDocuments(rows: ReportDocument[]) {
    let orderDocumentSubtotal = 0;
    let missingOrderDocumentSubtotals = 0;

    for (const row of rows) {
        if (row.subtotal === null) {
            missingOrderDocumentSubtotals++;
        } else {
            orderDocumentSubtotal += row.subtotal;
        }
    }

    return {
        orderDocumentCount: rows.length,
        orderDocumentSubtotal,
        missingOrderDocumentSubtotals,
    };
}

function summarizeRecordedOrders(rows: ReportDocument[]) {
    const statuses = new Map<string, ReportDocument[]>();

    for (const row of rows) {
        const status = statusOf(row) || "Unspecified";
        const group = statuses.get(status);

        if (group) {
            group.push(row);
        } else {
            statuses.set(status, [row]);
        }
    }

    return {
        ...summarizeOrderDocuments(rows),
        byStatus: [...statuses.entries()]
            .map(([status, group]) => ({ status, ...summarizeOrderDocuments(group) }))
            .sort(
                (a, b) =>
                    b.orderDocumentCount - a.orderDocumentCount || a.status.localeCompare(b.status),
            ),
    };
}

function monthlyActivity(activity: Activity, evidenceUnavailable: boolean) {
    const months = new Map<string, Activity>();

    for (const row of activity.cohort) {
        activityFor(months, row.created!.slice(0, 7)).cohort.push(row);
    }

    for (const row of activity.assigned) {
        activityFor(months, row.created!.slice(0, 7)).assigned.push(row);
    }

    for (const row of activity.awards) {
        activityFor(months, row.date!.slice(0, 7)).awards.push(row);
    }

    for (const row of activity.purchases) {
        activityFor(months, row.date!.slice(0, 7)).purchases.push(row);
    }

    for (const row of activity.orderDocuments) {
        activityFor(months, row.date!.slice(0, 7)).orderDocuments.push(row);
    }

    return [...months.keys()].sort().map((month) => {
        const group = months.get(month)!;

        return {
            month,
            ...summarizeCohort(group.cohort, evidenceUnavailable),
            ...summarizeWorkload(group.assigned),
            awards: group.awards.length,
            ...summarizePurchases(group.purchases),
            ...summarizeOrderDocuments(group.orderDocuments),
        };
    });
}

type Breakdown = CohortSummary & FinanceSummary & { name: string; awards: number };

function breakdown(
    all: Opportunity[],
    cohort: Opportunity[],
    awards: Transaction[],
    purchases: Transaction[],
    groupBy: (row: Opportunity) => string,
    evidenceUnavailable: boolean,
): Breakdown[] {
    const index = new Map(all.map((row) => [row.base, groupBy(row)]));
    const groups = new Map<
        string,
        { cohort: Opportunity[]; awards: number; purchases: Transaction[] }
    >();

    function at(name: string) {
        const group = groups.get(name) ?? { cohort: [], awards: 0, purchases: [] };
        groups.set(name, group);
        return group;
    }

    for (const row of cohort) {
        at(index.get(row.base)!).cohort.push(row);
    }

    for (const row of awards) {
        at(index.get(row.base)!).awards++;
    }

    for (const row of purchases) {
        at(index.get(row.base)!).purchases.push(row);
    }

    return [...groups.entries()]
        .map(([name, group]) => ({
            name,
            awards: group.awards,
            ...summarizeCohort(group.cohort, evidenceUnavailable),
            ...summarizePurchases(group.purchases),
        }))
        .sort(
            (a, b) =>
                b.total - a.total || b.orderValue - a.orderValue || a.name.localeCompare(b.name),
        );
}

function staffBreakdown(
    all: Opportunity[],
    { cohort, awards, purchases, orderDocuments }: Activity,
    evidenceUnavailable: boolean,
) {
    const owner = new Map(all.map((row) => [row.base, label(row.original?.rep ?? "")]));
    const reps = new Map<string, Activity>();

    for (const row of cohort) {
        activityFor(reps, owner.get(row.base)!).cohort.push(row);
        activityFor(reps, label(row.quote!.rep)).assigned.push(row);
    }

    for (const row of awards) {
        activityFor(reps, owner.get(row.base)!).awards.push(row);
    }

    for (const row of purchases) {
        activityFor(reps, row.rep).purchases.push(row);
    }

    for (const row of orderDocuments) {
        activityFor(reps, label(row.rep)).orderDocuments.push(row);
    }

    return {
        specialists: [...reps.keys()].sort().map((name) => {
            const activity = reps.get(name)!;
            let ownOrderValue = 0;
            let otherOrderValue = 0;
            let unknownOwnerValue = 0;

            for (const order of activity.purchases) {
                const original = owner.get(order.base);
                if (original === "Unassigned") {
                    unknownOwnerValue += order.value ?? 0;
                } else if (original === name) {
                    ownOrderValue += order.value ?? 0;
                } else {
                    otherOrderValue += order.value ?? 0;
                }
            }

            return {
                name,
                ...summarizeCohort(activity.cohort, evidenceUnavailable),
                ...summarizeWorkload(activity.assigned),
                awards: activity.awards.length,
                ...summarizePurchases(activity.purchases),
                ownOrderValue,
                otherOrderValue,
                unknownOwnerValue,
                ...summarizeOrderDocuments(activity.orderDocuments),
                monthly: monthlyActivity(activity, evidenceUnavailable),
            };
        }),
        intake: [...new Set(cohort.map((row) => label(row.original?.preparedBy ?? "")))]
            .sort()
            .map((name) => ({
                name,
                ...summarizeCohort(
                    cohort.filter((row) => label(row.original?.preparedBy ?? "") === name),
                    evidenceUnavailable,
                ),
            })),
    };
}

export type AviateReport = ReturnType<typeof buildAviateReport>;
