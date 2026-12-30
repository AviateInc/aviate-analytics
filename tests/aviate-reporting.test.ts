import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
    buildAviateReport,
    parseFileNumber,
    type ReportDocument,
    type ReportPeriods,
} from "../server/aviate-reporting";
import { reconcileTracker, type TrackerSnapshot } from "../server/tracker-reporting";

const window = { from: "2026-01-01", to: "2026-12-31" };
const periods: ReportPeriods = {
    cohort: window,
    awards: window,
    purchases: window,
    asOf: "2026-12-31",
};

function document(number: string, fields: Partial<ReportDocument> = {}): ReportDocument {
    return {
        id: number,
        number,
        type: "QUOTE",
        status: "Blue",
        date: "2026-07-01",
        created: "2026-07-01",
        expires: null,
        modified: null,
        superseded: false,
        revisionMaster: "",
        rep: "Original rep",
        preparedBy: "Intake owner",
        agency: "Agency",
        contact: "Purchasing contact",
        subtotal: 1_000_000,
        profit: 200_000,
        ...fields,
    };
}

test("Tracker reconciles each BPA purchase independently when invoice numbers repeat", () => {
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-12-23T12:00:00Z"),
        quotes: [
            {
                id: "1",
                number: "G26182-04",
                status: "Awarded ",
                color: "Blue",
                sourcesSought: "",
                received: "2026-07-01",
            },
            {
                id: "2",
                number: "F26182-04",
                status: "Submitted",
                color: "Blue",
                sourcesSought: "",
                received: "2026-07-01",
            },
            {
                id: "3",
                number: "G26182-05",
                status: "Dropped",
                color: "Dead",
                sourcesSought: "",
                received: "2026-07-01",
            },
        ],
        orders: [],
    };
    const order = {
        id: "1",
        channel: "grainger",
        number: "G26182-04-P1",
        quoteNumber: "G26182-04",
        invoice: "6308",
        status: "Closed",
        workflow: "Billed",
        received: "2026-08-31",
        cancelled: "",
    };
    snapshot.orders = [
        order,
        { ...order, id: "2", number: "G26182-04-P2", received: "2026-09-30" },
        { ...order, id: "3", number: "G26182-04-P2", received: "" },
        { ...order, id: "4", number: "G26182-04-P3", cancelled: "2026-11-01" },
        { ...order, id: "5", number: "Q26182-06-P1", quoteNumber: "Q26182-06" },
    ];
    const rows = [
        document("G26182-04"),
        document("F26182-04"),
        document("G26182-05", { status: "Dead" }),
        document("6308-G26182-04-P1", { type: "ORDER", status: "Billed", date: "2026-09-01" }),
        document("6308-G26182-04-P2", {
            type: "ORDER",
            status: "Orange",
            date: "2026-10-01",
            rep: "Follow-on rep",
        }),
        document("6308-G26182-04-P3", { type: "ORDER", status: "Orange", date: "2026-10-02" }),
        document("6308-G26182-04-P4", { type: "ORDER", status: "Orange", date: "2026-10-03" }),
        document("6308-Q26182-06", { type: "ORDER", status: "Billed", date: "2026-09-01" }),
    ];
    const merged = reconcileTracker(rows, snapshot, periods.asOf);
    const report = buildAviateReport(merged.rows, periods, true, null, merged.tracker);
    const bpa = report.bpas.find((contract) => contract.base === "G26182-04");
    assert.equal(bpa?.originalRep, "Original rep");
    const followOn = bpa?.transactions.find((purchase) => purchase.purchase === 2);
    assert.ok(followOn && "rep" in followOn);
    assert.equal(followOn.rep, "Follow-on rep");
    const publicBpa = buildAviateReport(
        merged.rows,
        periods,
        false,
        null,
        merged.tracker,
    ).bpas.find((contract) => contract.base === "G26182-04");
    assert.ok(publicBpa);
    assert.equal("originalRep" in publicBpa, false);
    assert.equal(
        publicBpa.transactions.some((purchase) => "rep" in purchase),
        false,
    );
    assert.deepEqual(
        bpa?.transactions.map((purchase) => purchase.purchase),
        [1, 2],
    );
    assert.deepEqual(
        bpa?.transactions.map((purchase) => purchase.date),
        ["2026-08-31", "2026-09-30"],
    );
    assert.equal(report.awards, 2);
    assert.equal(report.diagnostics.trackerCancelledOrders, 1);
    assert.equal(report.diagnostics.trackerOrdersForReview, 1);
    assert.equal(
        report.quotes.find((quote) => quote.base === "G26182-04")?.awardDocument?.dateSource,
        "Tracker PO receipt",
    );
    assert.equal(
        report.quotes.find((quote) => quote.base === "F26182-04")?.trackerStatus,
        "Submitted",
    );
    assert.equal(report.quotes.find((quote) => quote.base === "F26182-04")?.outcome, "expired");
    assert.equal(report.cohort.counts.dead, 1);
    assert.equal(
        report.staff?.specialists.find((row) => row.name === "Follow-on rep")?.orderValue,
        1_000_000,
    );
});

test("a matched Tracker subtotal mismatch stays in the register without changing award credit", () => {
    const { rows, tracker } = reconcileTracker(
        [
            document("Q26182-04"),
            document("8430-Q26182-04", {
                type: "ORDER",
                status: "Orange",
                date: "2026-08-05",
                subtotal: 153_377,
            }),
        ],
        {
            imported_at: new Date("2026-08-06T12:00:00Z"),
            quotes: [],
            orders: [
                {
                    id: "1",
                    channel: "standard",
                    number: "Q26182-04-P1",
                    quoteNumber: "Q26182-04",
                    invoice: "8430",
                    status: "Active",
                    workflow: "Awarded",
                    received: "2026-08-05",
                    cancelled: "",
                    subtotalCents: 702_919,
                },
            ],
        },
        periods.asOf,
    );

    const report = buildAviateReport(rows, periods, true, null, tracker);
    assert.equal(report.awards, 1);
    assert.equal(report.finance.orderValue, 153_377);
    assert.equal(report.diagnostics.trackerSubtotalMismatches, 1);
    assert.deepEqual(report.exceptions[0]?.subtotals, { quoteWerks: 153_377, tracker: 702_919 });

    const publicReport = buildAviateReport(rows, periods, false, null, tracker);
    assert.equal(publicReport.diagnostics.trackerSubtotalMismatches, 1);
    assert.ok(publicReport.exceptions.length > 0);
    assert.equal("subtotals" in publicReport.exceptions[0], false);
});

test("Tracker Dropped is a dead loss while a qualifying order still establishes an award", () => {
    const dropped = {
        status: " Dropped ",
        color: "Yellow",
        sourcesSought: "",
        received: "2026-07-01",
    };
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-12-29T11:20:00Z"),
        quotes: [
            { ...dropped, id: "1", number: "F26182-01" },
            { ...dropped, id: "2", number: "F26182-02", color: "Purple", sourcesSought: "Yes" },
            { ...dropped, id: "3", number: "F26182-03" },
            { ...dropped, id: "4", number: "F26182-04", status: "Sourced", color: "Purple" },
        ],
        orders: [],
    };
    const { rows, tracker } = reconcileTracker(
        [
            document("F26182-01", { status: "Yellow" }),
            document("F26182-02", { status: "Purple" }),
            document("F26182-03"),
            document("F26182-04", { status: "Purple" }),
            document("8100-F26182-03", { type: "ORDER", status: "Order", date: "2026-07-02" }),
        ],
        snapshot,
        periods.asOf,
    );
    const report = buildAviateReport(rows, periods, true, null, tracker);
    const byFile = new Map(report.quotes.map((quote) => [quote.base, quote]));

    assert.equal(byFile.get("F26182-01")?.docStatus, "Dead");
    assert.equal(byFile.get("F26182-01")?.trackerStatus, "Dropped");
    assert.equal(byFile.get("F26182-02")?.docStatus, "Dead");
    assert.equal(byFile.get("F26182-03")?.docStatus, "Order");
    assert.equal(byFile.get("F26182-04")?.docStatus, "Sources Sought");
    assert.equal(report.agedOpenWorkload.length, 0);
    assert.equal(report.cohort.counts.dead, 2);
    assert.equal(report.cohort.losses, 2);
    assert.equal(report.cohort.winRate, 1 / 3);
    assert.equal(report.cohort.decidedWinRate, 1 / 3);
    assert.equal(report.staff?.specialists[0].losses, 2);
    assert.equal(report.staff?.specialists[0].monthly[0].losses, 2);
});

test("Tracker recovers legacy invoices and unnumbered purchases only with corroborating records", () => {
    const order = {
        id: "1",
        channel: "grainger",
        quoteNumber: "G26182-04",
        number: "G26182-04-P1",
        invoice: "0034",
        workflow: "Awarded",
        status: "Active",
        received: "2026-08-01",
        cancelled: "",
    };
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-12-23T12:00:00Z"),
        quotes: [],
        orders: [
            order,
            { ...order, id: "2", number: "G26182-04-P2", invoice: "6005" },
            { ...order, id: "3", number: "G26182-04-P3", invoice: "6006" },
            { ...order, id: "4", number: "G26182-04-P4", invoice: "6006" },
        ],
    };
    const fields = { type: "ORDER", status: "Billed" };
    const rows = [
        document("G26182-04"),
        document("Q26182-05", { status: "Open", expires: "2026-12-25" }),
        document("Q26182-06", { status: "Dead" }),
        document("034-G26182-04", fields),
        document("6005-G26182-04", fields),
        document("6006-G26182-04", fields),
        document("035-G26182-04-P5", fields),
        document("6005-G26182-04-P9", fields),
    ];
    const merged = reconcileTracker(rows, snapshot, periods.asOf, true);
    const report = buildAviateReport(merged.rows, periods, true, null, merged.tracker);
    assert.equal(report.awards, 1);
    assert.deepEqual(
        report.bpas[0]?.transactions.map((row) => row.purchase),
        [1, 2],
    );
    assert.equal(report.diagnostics.trackerLegacyInvoices, 1);
    assert.equal(report.diagnostics.trackerRecoveredPurchases, 1);
    assert.equal(report.cohort.winRate, 1 / 3);
    assert.equal(report.cohort.decidedWinRate, 1 / 2);
    assert.ok(
        report.exceptions.some(
            (row) =>
                row.number === "6006-G26182-04" && row.reason.includes("omits the purchase number"),
        ),
    );
    assert.ok(
        report.exceptions.some(
            (row) => row.number === "035-G26182-04-P5" && row.reason === "Unsupported file number",
        ),
    );
    assert.ok(
        report.exceptions.some((row) => row.number === "G26182-04-P4" && row.source === "Tracker"),
    );
});

test("a shared invoice can identify P1 by corroborated subtotal and receipt date", () => {
    const first = {
        id: "tracker-p1",
        channel: "standard",
        quoteNumber: "Q26252-09",
        number: "Q26252-09-P1",
        invoice: "8341",
        workflow: "Awarded",
        status: "Active",
        received: "2026-10-27",
        cancelled: "",
        subtotalCents: 4822,
    };
    const followOn = { ...first, id: "tracker-p2", number: "Q26252-09-P2", subtotalCents: 14718 };
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-11-25T12:00:00Z"),
        quotes: [],
        orders: [first, followOn],
    };
    const order = { type: "ORDER", status: "Billed", date: "2026-10-27" };
    const rows = [
        document("Q26252-09"),
        document("8341-Q26252-09", { ...order, subtotal: 4822 }),
        document("8341-Q26252-09-P2", { ...order, subtotal: 14718 }),
    ];
    const merged = reconcileTracker(rows, snapshot, periods.asOf, true);
    const report = buildAviateReport(merged.rows, periods, true, null, merged.tracker);
    assert.equal(report.diagnostics.trackerSharedInvoiceMatches, 1);
    assert.equal(report.awards, 1);
    assert.equal(report.finance.purchases, 2);
    assert.equal(report.finance.orderValue, 19540);
    assert.deepEqual(
        report.bpas[0].transactions.map(({ purchase, isAward }) => [purchase, isAward]),
        [
            [1, true],
            [2, false],
        ],
    );
    assert.equal(merged.tracker.unmatchedOrders, 0);

    for (const otherSubtotal of [4822, null]) {
        const uncertain = reconcileTracker(
            rows,
            { ...snapshot, orders: [first, { ...followOn, subtotalCents: otherSubtotal }] },
            periods.asOf,
        );
        assert.equal(uncertain.rows[1]?.trackerOrder?.kind, "review");
    }
    const differentDate = reconcileTracker(
        [rows[0], { ...rows[1], date: "2026-10-28" }, rows[2]],
        snapshot,
        periods.asOf,
    );
    assert.equal(differentDate.rows[1]?.trackerOrder?.kind, "review");
});

test("documented adjustments are limited to management and the selected outcomes date", () => {
    const localPeriods = { ...periods, asOf: "2026-12-29" };
    const report = buildAviateReport([], localPeriods, true, null);
    const entries = report.documentedOrderAdjustments;
    assert.equal(entries.length, 11);
    assert.equal(
        entries.find((entry) => entry.quoteWerksNumber === "8427-Q26329-01")?.trackerNumber,
        "Q26239-01-P1",
    );
    assert.equal(entries.filter((entry) => entry.category === "Follow-on release").length, 4);
    assert.equal(report.awards, 0);
    assert.equal(report.finance.purchases, 0);

    const staff = buildAviateReport([], localPeriods, false, null);
    assert.deepEqual(staff.documentedOrderAdjustments, []);
    const beforeReview = buildAviateReport([], { ...localPeriods, asOf: "2026-12-28" }, true, null);
    assert.deepEqual(beforeReview.documentedOrderAdjustments, []);

    const withFinance = buildAviateReport([], { ...localPeriods, asOf: "2026-12-30" }, true, null);
    const finance = withFinance.documentedOrderAdjustments.filter(
        (entry) => entry.category === "Finance review",
    );
    assert.equal(finance.length, 21);
    assert.match(
        finance.find((entry) => entry.file === "F26345-02")?.adjustment ?? "",
        /5662-F26345-02/,
    );
    assert.match(
        finance.find((entry) => entry.file === "F26352-12")?.adjustment ?? "",
        /5658-F26352-12.*5685/,
    );
    assert.match(
        finance.find((entry) => entry.quoteWerksNumber === "7251-G26287-01-K9")?.adjustment ?? "",
        /unbilled/,
    );
});

test("KeepStock suffixes identify review leads without crediting purchases", () => {
    const release = document("7251-G26182-04-K24", {
        type: "ORDER",
        status: "Billed",
        date: "2026-12-16",
        subtotal: 17_666,
    });
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-12-29T11:20:00Z"),
        quotes: [],
        orders: [
            {
                id: "1",
                channel: "grainger",
                quoteNumber: "G26182-04",
                number: "G26182-04-P24",
                invoice: "7251",
                status: "Closed",
                workflow: "Awarded",
                received: "2026-12-24",
                cancelled: "",
                subtotalCents: 17_650,
            },
        ],
    };
    const review = reconcileTracker([release], snapshot, periods.asOf, true);
    assert.equal(review.rows[0].trackerOrder, undefined);
    assert.equal(review.tracker.unmatchedOrders, 1);
    assert.equal(review.tracker.exceptions[0]?.relatedDocument, release.number);
    const report = buildAviateReport(review.rows, periods, true, null, review.tracker);
    assert.equal(report.awards, 0);
    assert.equal(report.finance.purchases, 0);
    assert.equal(report.finance.orderValue, 0);

    const publicView = reconcileTracker([release], snapshot, periods.asOf);
    assert.equal(publicView.tracker.exceptions[0]?.relatedDocument, null);
    const duplicate = reconcileTracker(
        [release, { ...release, id: "duplicate" }],
        snapshot,
        periods.asOf,
        true,
    );
    assert.equal(duplicate.tracker.exceptions[0]?.relatedDocument, null);
    const outsideWindow = reconcileTracker(
        [{ ...release, date: "2026-12-01" }],
        snapshot,
        periods.asOf,
        true,
    );
    assert.equal(outsideWindow.tracker.exceptions[0]?.relatedDocument, null);
});

test("a matching invoice and subtotal on different files is a management review lead only", () => {
    const rows = [
        document("8115-Q26175-04", {
            type: "ORDER",
            status: "Billed",
            date: "2026-08-05",
            subtotal: 207870,
        }),
    ];
    const snapshot: TrackerSnapshot = {
        imported_at: new Date("2026-11-25T12:00:00Z"),
        quotes: [],
        orders: [
            {
                id: "case-8115",
                channel: "standard",
                quoteNumber: "Q26153-03",
                number: "Q26153-03-P1",
                invoice: "8115",
                workflow: "Billed",
                status: "Active",
                received: "2026-08-12",
                cancelled: "",
                subtotalCents: 207870,
            },
        ],
    };
    const merged = reconcileTracker(rows, snapshot, periods.asOf, true);
    assert.equal(merged.rows[0]?.trackerOrder?.kind, "review");
    assert.equal(merged.tracker.unmatchedOrders, 1);
    assert.equal(merged.tracker.exceptions[0]?.relatedDocument, "8115-Q26175-04");
    const report = buildAviateReport(merged.rows, periods, true, null, merged.tracker);
    assert.equal(report.awards, 0);
    assert.equal(report.finance.purchases, 0);
    const publicData = reconcileTracker(rows, snapshot, periods.asOf);
    assert.equal(publicData.tracker.exceptions[0]?.relatedDocument, null);

    const correctlyLinked = reconcileTracker(
        rows,
        {
            ...snapshot,
            orders: [
                ...snapshot.orders,
                {
                    ...snapshot.orders[0],
                    id: "correct-8115",
                    quoteNumber: "Q26175-04",
                    number: "Q26175-04-P1",
                },
            ],
        },
        periods.asOf,
        true,
    );
    assert.equal(correctlyLinked.rows[0]?.trackerOrder?.kind, "confirmed");
    assert.equal(correctlyLinked.tracker.unmatchedOrders, 1);
    assert.equal(correctlyLinked.tracker.exceptions[0]?.relatedDocument, null);
});

test("file numbers preserve prefixes and variants across inconsistent revision and purchase suffixes", () => {
    assert.deepEqual(parseFileNumber("8116-q26182-04 - A R-10 -P24"), {
        base: "Q26182-04A",
        invoice: "8116",
        revision: 10,
        purchase: 24,
    });
    assert.equal(parseFileNumber("G26182-04B-REV2")?.base, "G26182-04B");
    assert.equal(parseFileNumber("Q26182-04 R1")?.revision, 1);
    assert.equal(parseFileNumber("Q25366-04"), null);
    assert.equal(parseFileNumber("Q26182-04N"), null);
});

test("one first award and multiple pretax purchases use separate periods and staff attribution", () => {
    const rows = [
        document("Q26182-04", { superseded: true }),
        document("Q26182-04-R2", {
            date: "2026-07-10",
            rep: "Revision rep",
            subtotal: 1_200_000,
            status: "Dead",
        }),
        document("Q26182-04B", { status: "Purple" }),
        document("8116-Q26182-04", {
            type: "ORDER",
            status: "Billed",
            date: "2026-08-01",
            rep: "Original rep",
        }),
        document("8116-Q26182-04", {
            id: "invoice",
            type: "INVOICE",
            status: "Order",
            date: "2026-08-01",
        }),
        document("8117-Q26182-04-P2", {
            type: "ORDER",
            status: "Orange",
            date: "2026-09-01",
            rep: "Follow-on rep",
            subtotal: 500_000,
            profit: 50_000,
        }),
        document("8118-Q26182-04-P3", { type: "ORDER", status: "Cancelled", date: "2026-10-01" }),
    ];

    const report = buildAviateReport(rows, periods, true, null);
    assert.equal(report.cohort.total, 2);
    assert.equal(report.cohort.counts.awarded, 1);
    assert.equal(report.diagnostics.exactOrderStatuses, 0);
    assert.equal(report.diagnostics.inferredOrderDocuments, 2);
    assert.equal(report.evidenceUnavailable, false);
    assert.equal(report.cohort.counts.sourcesSought, 1);
    assert.equal(report.quotes.find((quote) => quote.base === "Q26182-04")?.value, 1_200_000);

    const awardedQuote = report.quotes.find((quote) => quote.base === "Q26182-04");
    assert.equal(awardedQuote?.docStatus, "Order");
    assert.equal(awardedQuote?.sourceStatus, "Dead");
    assert.deepEqual(awardedQuote?.awardDocument, {
        number: "8116-Q26182-04",
        date: "2026-08-01",
        sourceStatus: "Billed",
    });
    assert.equal(report.awards, 1);
    assert.equal(report.finance.purchases, 2);
    assert.equal(report.finance.orderValue, 1_500_000);
    assert.equal(report.finance.profit, 250_000);

    const original = report.staff?.specialists.find((row) => row.name === "Original rep");
    const assigned = report.staff?.specialists.find((row) => row.name === "Revision rep");
    const followOn = report.staff?.specialists.find((row) => row.name === "Follow-on rep");
    assert.equal(original?.awards, 1);
    assert.equal(original?.monthly.find((row) => row.month === "2026-07")?.counts.awarded, 1);
    assert.equal(original?.monthly.find((row) => row.month === "2026-08")?.awards, 1);
    assert.equal(assigned?.total, 0);
    assert.equal(assigned?.assigned, 1);
    assert.equal(assigned?.monthly[0].month, "2026-07");
    assert.equal(assigned?.monthly[0].assigned, 1);
    assert.equal(
        report.quotes.find((row) => row.base === "Q26182-04")?.assignedRep,
        "Revision rep",
    );
    assert.equal(followOn?.otherOrderValue, 500_000);
    assert.equal(followOn?.monthly[0].month, "2026-09");
    assert.equal(followOn?.monthly[0].orderValue, 500_000);
    assert.equal(followOn?.monthly[0].awards, 0);
    assert.equal(report.staff?.intake[0].name, "Intake owner");
    assert.equal(report.monthly.find((row) => row.month === "2026-09")?.awards, 0);
    assert.equal(report.monthly.find((row) => row.month === "2026-09")?.orderValue, 500_000);

    const publicReport = buildAviateReport(rows, periods, false, null);
    assert.equal(publicReport.staff, null);
    assert.deepEqual(publicReport.contacts, []);
    assert.doesNotMatch(
        JSON.stringify(publicReport),
        /Original rep|Revision rep|Follow-on rep|Purchasing contact|Intake owner|assignedRep/,
    );

    const september = { from: "2026-09-01", to: "2026-09-30" };
    const scoped = buildAviateReport(
        rows,
        { ...periods, awards: september, purchases: september },
        false,
        null,
    );
    assert.equal(scoped.cohort.counts.awarded, 1);
    assert.equal(scoped.awards, 0);
    assert.equal(scoped.finance.orderValue, 500_000);
});

test("loss boundary, uncertain order evidence and a lone follow-on purchase remain distinct", () => {
    const quote = document("Q26001-01", {
        date: "2026-01-01",
        created: "2026-01-01",
        expires: "2026-01-31",
        status: "Yellow",
    });
    assert.equal(
        buildAviateReport([quote], { ...periods, asOf: "2026-03-31" }, false, null).quotes[0]
            .outcome,
        "open",
    );

    const expired = buildAviateReport([quote], { ...periods, asOf: "2026-04-01" }, false, null);
    assert.equal(expired.quotes[0].outcome, "expired");
    assert.equal(expired.quotes[0].docStatus, "Timed-out loss");
    assert.equal(expired.cohort.losses, 1);

    const pendingOrder = document("8116-Q26001-01", {
        type: "ORDER",
        status: "Quoted",
        date: "2026-04-01",
    });
    const pending = buildAviateReport([quote, pendingOrder], periods, false, null);
    assert.equal(pending.cohort.counts.review, 1);
    assert.equal(pending.cohort.winRate, null);
    assert.equal(pending.diagnostics.orderDocumentsAwaitingReview, 1);

    const purchase = document("8117-Q26001-01-P2", {
        type: "ORDER",
        status: "Order",
        date: "2026-04-02",
    });
    const followOn = buildAviateReport([quote, pendingOrder, purchase], periods, false, null);
    assert.equal(followOn.awards, 0);
    assert.equal(followOn.finance.orderValue, 1_000_000);
    assert.equal(followOn.diagnostics.followOnWithoutAward, 1);
});

test("a reassigned, source-open quote stays in the current rep aging queue after statistical expiry", () => {
    const original = document("Q26001-01", {
        created: "2026-01-01",
        date: "2026-01-01",
        status: "Yellow",
        superseded: true,
    });
    const revision = document("Q26001-01-R1", {
        created: "2026-02-01",
        date: "2026-02-01",
        status: "Yellow",
        rep: "Current rep",
    });
    const report = buildAviateReport(
        [original, revision],
        { ...periods, asOf: "2026-04-02" },
        true,
        null,
    );
    const owner = report.staff?.specialists.find((row) => row.name === "Original rep");
    const assignee = report.staff?.specialists.find((row) => row.name === "Current rep");

    assert.equal(owner?.monthly[0].counts.expired, 1);
    assert.equal(owner?.assignedAgedOpen, 0);
    assert.equal(assignee?.assignedOpen, 0);
    assert.equal(assignee?.assignedAgedOpen, 1);
    assert.equal(assignee?.monthly[0].month, "2026-01");
    assert.equal(assignee?.monthly[0].assignedAgedOpen, 1);
    assert.deepEqual(report.agedOpenWorkload, [
        {
            base: "Q26001-01",
            number: "Q26001-01-R1",
            agency: "Agency",
            outcome: "expired",
            docStatus: "Timed-out loss",
            sourceStatus: "Yellow",
            trackerStatus: null,
            value: 1_000_000,
            since: "2026-01-01",
            days: 91,
            assignedRep: "Current rep",
        },
    ]);
});

test("open workload includes older cohorts, sorts oldest first and requires more than 30 days", () => {
    const asOf = "2026-04-02";
    const report = buildAviateReport(
        [
            document("Q26061-01", { created: "2026-03-02", date: "2026-03-02", status: "Open" }),
            document("Q26062-01", { created: "2026-03-03", date: "2026-03-03", status: "Open" }),
            document("Q26001-01", { created: "2026-01-01", date: "2026-01-01", status: "Open" }),
            document("Q26002-01", { created: "2026-01-02", date: "2026-01-02", status: "Open" }),
            document("8117-Q26002-01", { type: "ORDER", status: "Order", date: "2026-02-10" }),
        ],
        { ...periods, asOf, cohort: { from: "2026-04-01", to: asOf } },
        false,
        null,
    );

    assert.equal(report.cohort.agedOpen, 0);
    assert.deepEqual(
        report.agedOpenWorkload.map(({ base, days }) => [base, days]),
        [
            ["Q26001-01", 91],
            ["Q26061-01", 31],
        ],
    );
    assert.equal(
        report.agedOpenWorkload.some((row) => "assignedRep" in row),
        false,
    );
});

test("pending order documents remain in recorded activity without qualifying awards", () => {
    const base = "Q26182-04";
    const report = buildAviateReport(
        [
            document(base),
            document("8116-" + base, {
                type: "ORDER",
                status: "Quoted",
                date: "2026-08-01",
                rep: "Order rep",
                subtotal: 725_000,
            }),
            document("8117-" + base + "-P2", {
                type: "ORDER",
                status: "Submittal",
                date: "2026-08-02",
                rep: "Order rep",
                subtotal: null,
            }),
            document("8118-" + base + "-P3", {
                type: "ORDER",
                status: "Cancelled",
                date: "2026-08-03",
            }),
            document("8116-" + base, {
                id: "invoice",
                type: "INVOICE",
                status: "Billed",
                date: "2026-08-01",
            }),
            document("8119-" + base + "-P4", {
                type: "ORDER",
                status: "Billed",
                date: "2027-02-26",
            }),
        ],
        periods,
        true,
        null,
    );

    assert.equal(report.awards, 0);
    assert.equal(report.finance.purchases, 0);
    assert.equal(report.cohort.winRate, null);
    assert.equal(report.recordedOrders.orderDocumentCount, 2);
    assert.equal(report.recordedOrders.orderDocumentSubtotal, 725_000);
    assert.equal(report.recordedOrders.missingOrderDocumentSubtotals, 1);
    assert.deepEqual(
        report.recordedOrders.byStatus.map((row) => row.status),
        ["QUOTED", "SUBMITTAL"],
    );
    assert.equal(report.coverage, "2026-08-03");

    const rep = report.staff?.specialists.find((row) => row.name === "Order rep");
    assert.equal(rep?.orderDocumentCount, 2);
    assert.equal(rep?.monthly[0].orderDocumentSubtotal, 725_000);
    assert.equal(rep?.monthly[0].awards, 0);
});

test("an invoice number and a raw Order label do not substitute for an order document", () => {
    const report = buildAviateReport(
        [
            document("Q26182-04", { status: "Order" }),
            document("8116-Q26182-04", { type: "INVOICE", status: "Order", date: "2026-08-01" }),
        ],
        periods,
        true,
        null,
    );
    assert.equal(report.awards, 0);
    assert.equal(report.finance.purchases, 0);
    assert.equal(report.quotes[0].docStatus, "Needs review");
    assert.equal(report.quotes[0].awardDocument, null);
});

test("an existing quote with a later document date stays in its creation cohort and a known dead level is classified", () => {
    const report = buildAviateReport(
        [document("Q26182-04", { date: "2027-01-01", status: "DEAD L3" })],
        periods,
        false,
        null,
    );
    assert.equal(report.cohort.total, 1);
    assert.equal(report.cohort.counts.dead, 1);
    assert.equal(report.coverage, "2026-07-01");
});
