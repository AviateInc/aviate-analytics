import type { AviateReport, DateRange } from "../server/aviate-reporting";
import { csvHeading, csvTable, csvUsd, type CsvField } from "./csv";
import { quoteColumns, quotePeriodColumns } from "./dashboard-csv";

export type Specialist = NonNullable<AviateReport["staff"]>["specialists"][number];
type Periods = AviateReport["periods"];
type Quote = AviateReport["quotes"][number];
type MetricSection = { section: string; fields: CsvField[] };

export const monthInPeriod = (month: string, period: DateRange) =>
    month >= period.from.slice(0, 7) && month <= period.to.slice(0, 7);

const percent = (rate: number | null) => (rate === null ? null : Number((rate * 100).toFixed(4)));

function filename(name: string, report: string, asOf: string) {
    const slug = name
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60);
    return `aviate-${slug || "specialist"}-${report}-${asOf}.csv`;
}

export function specialistPerformanceCsv(
    specialist: Specialist,
    periods: Periods,
    evidenceUnavailable: boolean,
    scope: "performance" | "summary" = "performance",
) {
    function metricsFor(
        metrics: Specialist | Specialist["monthly"][number],
        month: string | null,
    ): MetricSection[] {
        const creation = month === null || monthInPeriod(month, periods.cohort);
        const award = month === null || monthInPeriod(month, periods.awards);
        const purchase = month === null || monthInPeriod(month, periods.purchases);
        const purchaseEvidence = purchase && !evidenceUnavailable;
        const periodTotal = month === null && purchaseEvidence;
        return [
            {
                section: "Quote Activity",
                fields: [
                    ["Opportunities Originated", creation ? metrics.total : null],
                    ["Current Assignments", creation ? metrics.assigned : null],
                    ["Active Pipeline", creation ? metrics.assignedOpen : null],
                    ["Source Open Over 30 Days", creation ? metrics.assignedAgedOpen : null],
                    ["Pretax Quote Value", creation ? csvUsd(metrics.quotedValue) : null, "USD"],
                ],
            },
            {
                section: "Wins and Losses",
                fields: [
                    [
                        "Cohort Wins",
                        creation && !evidenceUnavailable ? metrics.counts.awarded : null,
                    ],
                    ["Cohort Losses", creation ? metrics.losses : null],
                    ["Cohort Win Rate", creation ? percent(metrics.winRate) : null, "%"],
                    [
                        "Decided Quote Win Rate",
                        creation ? percent(metrics.decidedWinRate) : null,
                        "%",
                    ],
                    ["Awards Received", award && !evidenceUnavailable ? metrics.awards : null],
                ],
            },
            {
                section: "Orders and Purchases",
                fields: [
                    ["Recorded Order Documents", purchase ? metrics.orderDocumentCount : null],
                    [
                        "Pretax Recorded Document Subtotal",
                        purchase ? csvUsd(metrics.orderDocumentSubtotal) : null,
                        "USD",
                    ],
                    ["Confirmed Purchases", purchaseEvidence ? metrics.purchases : null],
                    ["Order Value", purchaseEvidence ? csvUsd(metrics.orderValue) : null, "USD"],
                    [
                        "Order Value on Own Opportunities",
                        periodTotal ? csvUsd(specialist.ownOrderValue) : null,
                        "USD",
                    ],
                    [
                        "Order Value on Other Specialists' Opportunities",
                        periodTotal ? csvUsd(specialist.otherOrderValue) : null,
                        "USD",
                    ],
                    [
                        "Order Value With Unknown Original Owner",
                        periodTotal ? csvUsd(specialist.unknownOwnerValue) : null,
                        "USD",
                    ],
                ],
            },
            {
                section: "Profitability",
                fields: [
                    ["Profit", purchaseEvidence ? csvUsd(metrics.profit) : null, "USD"],
                    [
                        "Weighted Margin",
                        purchaseEvidence ? percent(metrics.weightedMargin) : null,
                        "%",
                    ],
                    [
                        "Average Margin",
                        purchaseEvidence ? percent(metrics.averageMargin) : null,
                        "%",
                    ],
                ],
            },
            {
                section: "Data Coverage",
                fields: [
                    ["Quotes With Missing Values", creation ? metrics.missingQuoteValues : null],
                    [
                        "Purchases With Missing Values",
                        purchaseEvidence ? metrics.missingValues : null,
                    ],
                    [
                        "Purchases With Missing Profit",
                        purchaseEvidence ? metrics.missingProfit : null,
                    ],
                ],
            },
        ];
    }

    const context: CsvField[] = [
        ["Contract Specialist", specialist.name],
        ["Outcomes As Of", periods.asOf],
        ["Quote Creation Start", periods.cohort.from],
        ["Quote Creation End", periods.cohort.to],
        ["Award Period Start", periods.awards.from],
        ["Award Period End", periods.awards.to],
        ["Purchase Period Start", periods.purchases.from],
        ["Purchase Period End", periods.purchases.to],
    ];
    const totals = metricsFor(specialist, null);
    const exportName = filename(specialist.name, scope, periods.asOf);

    if (scope === "summary") {
        return {
            filename: exportName,
            header: "Section,Metric,Value,Unit",
            rows: [{ section: "Report Details", fields: context }, ...totals].flatMap(
                ({ section, fields }) =>
                    fields.map(([label, value, unit]) => [section, label, value, unit ?? null]),
            ),
        };
    }

    const totalFields = totals.flatMap(({ fields }) => fields);
    const contextValues = context.map(([, value]) => value);
    return {
        filename: exportName,
        header: [
            "Row Type",
            "Reporting Period",
            ...context.map(([label]) => label),
            ...totalFields.map(([label, , unit]) => csvHeading(label, unit)),
        ].join(","),
        rows: [
            ["Total", "Period total", ...contextValues, ...totalFields.map(([, value]) => value)],
            ...specialist.monthly.map((month) => [
                "Month",
                month.month,
                ...contextValues,
                ...metricsFor(month, month.month).flatMap(({ fields }) =>
                    fields.map(([, value]) => value),
                ),
            ]),
        ],
    };
}

export function specialistQuotes(quotes: Quote[], name: string) {
    return quotes.filter((quote) => quote.originalRep === name || quote.assignedRep === name);
}

export function specialistQuoteCsv(name: string, quotes: Quote[], periods: Periods) {
    return {
        filename: filename(name, "quotes", periods.asOf),
        ...csvTable(
            [
                ...quoteColumns,
                ["Contract Specialist", () => name],
                ["Original Sales Rep", (quote) => quote.originalRep ?? null],
                ["Assigned Sales Rep", (quote) => quote.assignedRep ?? null],
                [
                    "Originated by Specialist",
                    (quote) => (quote.originalRep === name ? "Yes" : "No"),
                ],
                ["Assigned to Specialist", (quote) => (quote.assignedRep === name ? "Yes" : "No")],
                ["Source Open Over 30 Days", (quote) => (quote.agedOpen ? "Yes" : "No")],
                ...quotePeriodColumns(periods),
            ],
            quotes,
        ),
    };
}
