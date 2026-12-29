import {
    isEligibleOrderDocument,
    parseFileNumber,
    type Outcome,
    type ReportDocument,
} from "./aviate-reporting";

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
    subtotalCents?: number | null;
};

export type TrackerSnapshot = {
    imported_at: Date;
    quotes: TrackerQuote[];
    orders: TrackerOrder[];
};

export type TrackerQuoteEvidence = { status: string; outcome: Outcome | null };
export type TrackerOrderEvidence =
    | { kind: "review" | "cancelled"; reason: string }
    | {
          kind: "confirmed";
          received: string;
          purchase: number;
          invoice: string | null;
          subtotal?: number;
          match?:
              | "legacy invoice"
              | "purchase recovered from invoice"
              | "shared invoice receipt and subtotal";
      };

const normalized = (value: string) => value.trim().toUpperCase();
const invoiceNumber = (value: string) => {
    const invoice = normalized(value);
    return /^\d{1,4}$/.test(invoice) ? invoice.padStart(4, "0") : invoice;
};

function parseLegacyInvoice(input: string) {
    const number = input.trim();
    const prefix = /^(\d{1,3})(?=[\s-])/.exec(number)?.[1];
    return prefix ? parseFileNumber(invoiceNumber(prefix) + number.slice(prefix.length)) : null;
}
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-01-01";
const cancelled = new Set(["CANCELED", "CANCELLED", "VOID", "VOIDED"]);
const awarded = new Set(["AWARDED", "ORDERED", "BILLED", "PAID", "CLOSED"]);
const counterpartWindowMs = 14 * 86_400_000;
const quoteOutcomes = new Map<string, Outcome>([
    ["INITIATED", "open"],
    ["PENDING", "open"],
    ["SUBMITTED", "approved"],
    ["DROPPED", "dead"],
    ["AWARDED", "review"],
]);

function add<T>(index: Map<string, T[]>, key: string, value: T) {
    const group = index.get(key) ?? [];
    group.push(value);
    index.set(key, group);
}

function quoteEvidence(row: TrackerQuote): TrackerQuoteEvidence {
    const status = normalized(row.status);
    const outcome = quoteOutcomes.get(status) ?? null;
    const sourcesSought =
        ["1", "YES", "TRUE"].includes(normalized(row.sourcesSought)) ||
        (status === "SOURCED" && normalized(row.color) === "PURPLE");
    return {
        status: row.status.trim(),
        outcome:
            sourcesSought && status !== "AWARDED" && outcome !== "dead" ? "sourcesSought" : outcome,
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
    const invoices = new Set(rows.map((row) => invoiceNumber(row.invoice)).filter(Boolean));
    if (dates.size === 1 && invoices.size <= 1) {
        const receipt = receipts[0];
        const subtotals = new Set(
            receipts.flatMap((row) => (row.subtotalCents ? [row.subtotalCents] : [])),
        );
        return {
            kind: "confirmed",
            received: receipt.received,
            purchase,
            invoice: [...invoices][0] ?? null,
            ...(subtotals.size === 1 ? { subtotal: [...subtotals][0] } : {}),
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

function sharedInvoicePurchase(
    row: ReportDocument,
    base: string,
    invoice: string,
    slots: Set<number>,
    orders: Map<string, TrackerOrder[]>,
) {
    const documentDate = row.date;
    const subtotal = row.subtotal;
    if (!documentDate || !date(documentDate) || subtotal === null) {
        return null;
    }

    const candidates = [...slots].flatMap((purchase) => {
        const plausible = (orders.get(`${base}:${purchase}`) ?? []).filter(
            (order) =>
                invoiceNumber(order.invoice) === invoice &&
                (!date(order.received) || order.received === documentDate) &&
                (order.subtotalCents == null || order.subtotalCents === subtotal),
        );
        return plausible.length ? [{ purchase, plausible }] : [];
    });
    const [candidate] = candidates;
    return candidates.length === 1 &&
        candidate.plausible.some(
            (order) => order.received === documentDate && order.subtotalCents === subtotal,
        )
        ? candidate.purchase
        : null;
}

type QuoteWerksCounterpart = { id: string; number: string; base: string; date: string };

function keepStockPurchase(input: string) {
    const number = normalized(input);
    if (!/-K\d+$/.test(number)) {
        return null;
    }
    return parseFileNumber(number.replace(/-K(\d+)$/, "-P$1"));
}

function possibleCounterpart(
    row: TrackerOrder,
    quoteWerks: Map<string, QuoteWerksCounterpart[]>,
    keepStock: Map<string, QuoteWerksCounterpart[]>,
    confirmed: Set<string>,
) {
    const base = parseFileNumber(row.quoteNumber)?.base;
    const invoice = invoiceNumber(row.invoice);
    const receipt = row.received;
    if (
        !base ||
        !invoice ||
        row.subtotalCents == null ||
        row.subtotalCents <= 0 ||
        !date(receipt) ||
        !awarded.has(normalized(row.workflow)) ||
        cancelled.has(normalized(row.status))
    ) {
        return null;
    }

    const nearReceipt = (order: QuoteWerksCounterpart) =>
        Math.abs(Date.parse(receipt) - Date.parse(order.date)) <= counterpartWindowMs;
    const purchase = parseFileNumber(row.number);
    if (
        row.channel === "grainger" &&
        purchase?.base === base &&
        purchase.purchase &&
        purchase.purchase > 1
    ) {
        const releases = (keepStock.get(`${base}:${invoice}:${purchase.purchase}`) ?? []).filter(
            nearReceipt,
        );
        if (releases.length) {
            return releases.length === 1 ? releases[0].number : null;
        }
    }

    const nearby = (quoteWerks.get(`${invoice}:${row.subtotalCents}`) ?? []).filter(nearReceipt);
    const [candidate] = nearby;
    return nearby.length === 1 && candidate.base !== base && !confirmed.has(candidate.id)
        ? candidate.number
        : null;
}

export function reconcileTracker(
    documents: ReportDocument[],
    snapshot: TrackerSnapshot,
    asOf: string,
    management = false,
) {
    const quotes = new Map<string, { revision: number; evidence: TrackerQuoteEvidence }[]>();
    for (const row of snapshot.quotes) {
        const file = parseFileNumber(row.number);
        if (file && (!date(row.received) || row.received <= asOf)) {
            add(quotes, file.base, { revision: file.revision, evidence: quoteEvidence(row) });
        }
    }

    const orders = new Map<string, TrackerOrder[]>();
    const purchaseSlotsByInvoice = new Map<string, Set<number>>();
    for (const row of snapshot.orders) {
        const quote = parseFileNumber(row.quoteNumber);
        const order = parseFileNumber(row.number);
        if (quote && order?.base === quote.base) {
            const purchase = order.purchase ?? 1;
            add(orders, `${order.base}:${purchase}`, row);
            const invoice = invoiceNumber(row.invoice);
            if (invoice) {
                const key = `${order.base}:${invoice}`;
                const slots = purchaseSlotsByInvoice.get(key) ?? new Set<number>();
                slots.add(purchase);
                purchaseSlotsByInvoice.set(key, slots);
            }
        }
    }

    const matched = new Set<TrackerOrder>();
    const quoteWerksByInvoiceAndSubtotal = new Map<string, QuoteWerksCounterpart[]>();
    const keepStockByPurchase = new Map<string, QuoteWerksCounterpart[]>();
    const rows = documents.map((row): ReportDocument => {
        const standard =
            parseFileNumber(row.number) ??
            (!row.number.trim() ? parseFileNumber(row.revisionMaster) : null);
        const activeOrder = !row.superseded && normalized(row.type) === "ORDER";
        const file = standard ?? (activeOrder ? parseLegacyInvoice(row.number) : null);
        if (!file) {
            if (
                management &&
                activeOrder &&
                row.date &&
                date(row.date) &&
                row.date <= asOf &&
                isEligibleOrderDocument(row)
            ) {
                const candidate = keepStockPurchase(row.number);
                if (
                    candidate?.base.startsWith("G") &&
                    candidate.invoice &&
                    candidate.purchase &&
                    candidate.purchase > 1
                ) {
                    add(
                        keepStockByPurchase,
                        `${candidate.base}:${candidate.invoice}:${candidate.purchase}`,
                        {
                            id: row.id,
                            number: row.number,
                            base: candidate.base,
                            date: row.date,
                        },
                    );
                }
            }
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
        if (!activeOrder) {
            return row;
        }

        if (
            management &&
            file.invoice &&
            row.subtotal !== null &&
            row.subtotal > 0 &&
            row.date &&
            date(row.date) &&
            row.date <= asOf &&
            isEligibleOrderDocument(row)
        ) {
            add(quoteWerksByInvoiceAndSubtotal, `${file.invoice}:${row.subtotal}`, {
                id: row.id,
                number: row.number,
                base: file.base,
                date: row.date,
            });
        }

        const matchingSlots = file.invoice
            ? purchaseSlotsByInvoice.get(`${file.base}:${file.invoice}`)
            : undefined;
        if (!standard && !matchingSlots?.size) {
            return row;
        }
        let purchase = file.purchase;
        let matchedSharedInvoice = false;
        if (purchase === null && file.invoice && matchingSlots && matchingSlots.size > 1) {
            purchase = sharedInvoicePurchase(row, file.base, file.invoice, matchingSlots, orders);
            if (purchase === null) {
                return {
                    ...row,
                    trackerOrder: {
                        kind: "review",
                        reason: "QuoteWerks omits the purchase number and Tracker reuses this invoice on the file",
                    },
                };
            }
            matchedSharedInvoice = true;
        }
        const [invoicePurchase] = matchingSlots ?? [];
        purchase ??= invoicePurchase ?? 1;
        const group = orders.get(`${file.base}:${purchase}`) ?? [];
        const invoices = new Set(
            group.map((order) => invoiceNumber(order.invoice)).filter(Boolean),
        );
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
            ? group.filter((order) => {
                  const invoice = invoiceNumber(order.invoice);
                  return invoice === file.invoice || (!!standard && !invoice);
              })
            : group;
        if (!candidates.length) {
            if (!standard) {
                return row;
            }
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
        const evidence = orderEvidence(candidates, purchase, asOf);
        if (evidence.kind === "confirmed") {
            if (matchedSharedInvoice) {
                evidence.match = "shared invoice receipt and subtotal";
            } else if (!standard) {
                evidence.match = "legacy invoice";
            } else if (file.purchase === null && purchase > 1) {
                evidence.match = "purchase recovered from invoice";
            }
        }
        return { ...row, trackerFile: standard ? undefined : file, trackerOrder: evidence };
    });

    const confirmed = new Set(
        management
            ? rows
                  .filter(
                      (row) =>
                          row.trackerOrder?.kind === "confirmed" && isEligibleOrderDocument(row),
                  )
                  .map((row) => row.id)
            : [],
    );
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
            exceptions: (management ? unmatched : unmatched.slice(0, 25)).map((row) => ({
                id: `${row.channel}:${row.id}`,
                number: row.number || row.quoteNumber,
                status: row.workflow || row.status,
                source: "Tracker" as const,
                date: row.received || null,
                reason: "No corroborating QuoteWerks order for this Tracker record",
                relatedDocument: management
                    ? possibleCounterpart(
                          row,
                          quoteWerksByInvoiceAndSubtotal,
                          keepStockByPurchase,
                          confirmed,
                      )
                    : null,
            })),
        },
    };
}

export type TrackerReport = ReturnType<typeof reconcileTracker>["tracker"];
