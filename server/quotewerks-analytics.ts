import { pool } from "../db/client";
import { buildAnalytics, type Opportunity, type Status } from "./analytics";
import {
    buildAviateReport,
    isEligibleOrderDocument,
    orderDate,
    parseFileNumber,
    type DateRange,
    type ReportDocument,
    type ReportPeriods,
} from "./aviate-reporting";
import { reconcileTracker, type TrackerSnapshot } from "./tracker-reporting";

export type RequestedPeriods = Partial<ReportPeriods>;

type StoredDocument = Omit<ReportDocument, "subtotal" | "profit"> & {
    subtotal: string | null;
    profit: string | null;
    imported_at: Date | null;
};

function cents(value: string | null) {
    if (value === null) {
        return null;
    }
    const result = Number(value);
    return Number.isSafeInteger(result) ? result : null;
}

function trailingYear(end: string): DateRange {
    const date = new Date(end + "T00:00:00Z");
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - 11);
    return { from: date.toISOString().slice(0, 10), to: end };
}

function reportingToday() {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts();
    return ["year", "month", "day"]
        .map((type) => parts.find((part) => part.type === type)?.value)
        .join("-");
}

export async function loadQuoteWerksAnalytics(requested: RequestedPeriods, management: boolean) {
    const [documents, trackerSnapshot] = await Promise.all([
        pool.query<StoredDocument>(`
    SELECT h.id::text AS id, COALESCE(h.doc_no, '') AS number, COALESCE(h.doc_type, '') AS type,
      COALESCE(h.doc_status, '') AS status, h.doc_date::text AS date, h.created_date::text AS created,
      h.expiration_date::text AS expires, h.last_modified::text AS modified,
      COALESCE(h.superseded, false) AS superseded, COALESCE(h.revision_master_doc_no, '') AS "revisionMaster",
      COALESCE(h.sales_rep, '') AS rep, COALESCE(h.prepared_by, '') AS "preparedBy",
      COALESCE(h.sold_to_company, '') AS agency, COALESCE(h.sold_to_contact, '') AS contact,
      round(h.subtotal * 100)::text AS subtotal, round(h.profit_amount * 100)::text AS profit,
      s.imported_at
    FROM quote_werks.document_headers h
    LEFT JOIN quote_werks.import_state s ON s.singleton
    WHERE upper(btrim(COALESCE(h.doc_type, ''))) IN ('QUOTE','ORDER');
  `),
        pool
            .query<TrackerSnapshot>(
                "SELECT imported_at, quotes, orders FROM tracker.snapshot WHERE singleton",
            )
            .catch((error) => {
                if (error.code === "42P01" || error.code === "3F000") {
                    return null;
                }
                throw error;
            }),
    ]);

    const asOf = requested.asOf ?? reportingToday();
    const stored = documents.rows.map((row) => ({
        ...row,
        subtotal: cents(row.subtotal),
        profit: cents(row.profit),
    }));
    const snapshot = trackerSnapshot?.rows[0];
    const reconciled = snapshot ? reconcileTracker(stored, snapshot, asOf, management) : null;
    const rows = reconciled?.rows ?? stored;

    let latestCohort = "";
    let latestOrder = "";
    let latestOrderType = "";

    for (const row of rows) {
        const type = row.type.trim().toUpperCase();
        const file = row.trackerFile ?? parseFileNumber(row.number);
        const date = orderDate(row) ?? "";
        const created = row.created ?? row.date ?? "";

        if (
            type === "QUOTE" &&
            file &&
            !file.revision &&
            (file.purchase ?? 1) === 1 &&
            !file.invoice &&
            created <= asOf &&
            created > latestCohort
        ) {
            latestCohort = created;
        }

        if (file && isEligibleOrderDocument(row) && date <= asOf && date > latestOrder) {
            latestOrder = date;
        }

        if (type === "ORDER" && row.date && row.date <= asOf && row.date > latestOrderType) {
            latestOrderType = row.date;
        }
    }

    const periods = {
        asOf,
        cohort: requested.cohort ?? trailingYear(latestCohort || asOf),
        awards: requested.awards ?? trailingYear(latestOrder || latestOrderType || asOf),
        purchases: requested.purchases ?? trailingYear(latestOrder || latestOrderType || asOf),
    };

    const report = buildAviateReport(
        rows,
        periods,
        management,
        documents.rows[0]?.imported_at?.toISOString() ?? null,
        reconciled?.tracker,
    );

    const statusMap = {
        awarded: "won",
        dead: "lost",
        expired: "lost",
        open: "open",
        approved: "open",
        withdrawn: "passed",
        dropped: "passed",
        sourcesSought: "unclassified",
        review: "unclassified",
    } satisfies Record<string, Status>;

    const opportunities: Opportunity[] = report.quotes.map((quote) => ({
        id: quote.base,
        quoteNo: quote.number,
        specialist: management ? (quote.originalRep ?? "Unassigned") : "Restricted",
        customer: quote.agency,
        status: statusMap[quote.outcome],
        sourceStatus: quote.sourceStatus,
        quoteDate: quote.created,
        valueCents: quote.value ?? 0,
        profitCents: 0,
    }));

    const compatible = buildAnalytics(
        opportunities,
        periods.cohort.from,
        periods.cohort.to,
        "quotewerks",
        latestCohort || null,
    );

    // The compatibility fields describe quote cohorts. Financial and award periods are in reporting.
    return {
        ...compatible,
        specialists: management ? compatible.specialists : [],
        summary: {
            ...compatible.summary,
            winRate: report.cohort.winRate,
            quoted: report.cohort.quotedValue,
            awarded: report.cohort.counts.awarded
                ? opportunities
                      .filter((row) => row.status === "won")
                      .reduce((sum, row) => sum + row.valueCents, 0)
                : 0,
        },
        reporting: report,
    };
}
