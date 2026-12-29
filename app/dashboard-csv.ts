import type { Opportunity } from "../server/analytics";
import type { AviateReport, Outcome } from "../server/aviate-reporting";
import { csvTable, csvUsd, type CsvColumn } from "./csv";

type Quote = AviateReport["quotes"][number];
type Periods = AviateReport["periods"];

export const quoteColumns: CsvColumn<Quote>[] = [
    ["Base File", (quote) => quote.base],
    ["Quote Document", (quote) => quote.number],
    ["Agency", (quote) => quote.agency],
    ["Date Created", (quote) => quote.created],
    ["Aviate DocStatus", (quote) => quote.docStatus],
    ["QuoteWerks Status", (quote) => quote.sourceStatus],
    ["Tracker Status", (quote) => quote.trackerStatus],
    ["Pretax Quote Value", (quote) => csvUsd(quote.value), "USD"],
    ["Award Document", (quote) => quote.awardDocument?.number ?? null],
    ["Award Date", (quote) => quote.awardDocument?.date ?? null],
    ["Award Source Status", (quote) => quote.awardDocument?.sourceStatus ?? null],
    [
        "Award Date Source",
        (quote) =>
            quote.awardDocument?.dateSource ??
            (quote.awardDocument ? "QuoteWerks document date" : null),
    ],
];

export function quotePeriodColumns(periods: Periods): CsvColumn<Quote>[] {
    return [
        ["Outcomes As Of", () => periods.asOf],
        ["Quote Creation Start", () => periods.cohort.from],
        ["Quote Creation End", () => periods.cohort.to],
    ];
}

export function quoteRegisterCsv(
    quotes: Quote[],
    labels: Record<Outcome, string>,
    periods: Periods,
) {
    return {
        filename: "aviate-quotewerks-quotes.csv",
        ...csvTable(
            [
                ...quoteColumns,
                ["Outcome", (quote) => labels[quote.outcome]],
                ...quotePeriodColumns(periods),
            ],
            quotes,
        ),
    };
}

export function sourceExceptionsCsv(exceptions: AviateReport["exceptions"], asOf: string) {
    return {
        filename: "aviate-source-exceptions.csv",
        ...csvTable(
            [
                ["Source", (row) => row.source],
                ["Document ID", (row) => row.id],
                ["Document Number", (row) => row.number],
                ["Source Date", (row) => row.date],
                ["Source Status", (row) => row.status],
                ["Issue", (row) => row.reason],
                [
                    "QuoteWerks Pretax Subtotal",
                    (row) => csvUsd(row.subtotals?.quoteWerks ?? null),
                    "USD",
                ],
                ["Tracker Pretax Subtotal", (row) => csvUsd(row.subtotals?.tracker ?? null), "USD"],
                ["Possible QuoteWerks Order", (row) => row.relatedDocument ?? null],
                ["Outcomes As Of", () => asOf],
            ],
            exceptions,
        ),
    };
}

export function orderAdjustmentsCsv(rows: AviateReport["documentedOrderAdjustments"]) {
    return {
        filename: "aviate-documented-order-adjustments.csv",
        ...csvTable(
            [
                ["Aviate File", (row) => row.file],
                ["Adjustment Type", (row) => row.category],
                ["Recorded Date", (row) => row.documentedOn],
                ["QuoteWerks Document", (row) => row.quoteWerksNumber],
                ["QuoteWerks Document ID", (row) => row.quoteWerksId],
                ["Tracker Purchase", (row) => row.trackerNumber],
                ["Tracker Record ID", (row) => row.trackerId],
                ["Documented Adjustment", (row) => row.adjustment],
                ["Supporting Evidence", (row) => row.evidence],
            ],
            rows,
        ),
    };
}

export function basicQuotesCsv(quotes: Opportunity[], live: boolean) {
    const columns: CsvColumn<Opportunity>[] = [
        ["Quote Number", (quote) => quote.quoteNo],
        ["Customer", (quote) => quote.customer],
        ["Contract Specialist", (quote) => quote.specialist],
        ["Quote Date", (quote) => quote.quoteDate],
        ["Status", (quote) => quote.status],
        ["Quote Value", (quote) => csvUsd(quote.valueCents), "USD"],
        ["Profit", (quote) => csvUsd(quote.profitCents), "USD"],
    ];

    if (live) {
        columns.push(["QuoteWerks Status", (quote) => quote.sourceStatus ?? null]);
    }

    return {
        filename: live ? "aviate-quotewerks-quotes.csv" : "aviate-demo-quotes.csv",
        ...csvTable(columns, quotes),
    };
}
