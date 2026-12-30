import { pool } from "../db/client";
import { loadQuoteWerksAnalytics } from "./quotewerks-analytics";

export const maxGoalCents = 1_000_000_000_000;

export type FinancialGoalActual = {
    through: string;
    importedAt: string;
    orderValue: number;
    missingValues: number;
    monthly: { month: string; orderValue: number }[];
};

export type FinancialGoal = {
    year: number;
    years: number[];
    targetCents: number | null;
    status: "available" | "upcoming" | "unavailable";
    actual: FinancialGoalActual | null;
};

export async function loadFinancialGoal(
    requestedYear: number | null,
    today: string,
): Promise<FinancialGoal> {
    const { rows } = await pool.query<{ year: number; target_cents: string }>(
        "SELECT year, target_cents FROM financial_goals ORDER BY year DESC",
    );
    const currentYear = Number(today.slice(0, 4));
    const nextYear = currentYear + 1;
    const hasCurrentGoal = rows.some((row) => row.year === currentYear);
    const hasNextGoal = rows.some((row) => row.year === nextYear);
    const year = requestedYear ?? (hasCurrentGoal && !hasNextGoal ? currentYear : nextYear);
    const years = [
        ...new Set([currentYear - 1, currentYear, nextYear, ...rows.map((row) => row.year)]),
    ].sort((a, b) => b - a);
    const savedTarget = rows.find((row) => row.year === year);
    const goal: FinancialGoal = {
        year,
        years,
        targetCents: savedTarget ? Number(savedTarget.target_cents) : null,
        status: year > currentYear ? "upcoming" : "unavailable",
        actual: null,
    };
    if (goal.status === "upcoming") {
        return goal;
    }

    const from = `${year}-01-01`;
    const to = year === currentYear ? today : `${year}-12-31`;
    const purchases = { from, to };
    try {
        const { reporting } = await loadQuoteWerksAnalytics(
            { purchases, cohort: purchases, awards: purchases, asOf: to },
            false,
        );
        if (!reporting.importedAt || reporting.evidenceUnavailable) {
            return goal;
        }
        return {
            ...goal,
            status: "available",
            actual: {
                through: to,
                importedAt: reporting.importedAt,
                orderValue: reporting.finance.orderValue,
                missingValues: reporting.finance.missingValues,
                monthly: reporting.monthly
                    .filter(({ month }) => month.startsWith(`${year}-`))
                    .map(({ month, orderValue }) => ({ month, orderValue })),
            },
        };
    } catch {
        console.error("Could not load QuoteWerks actuals for the financial goal.");
        return goal;
    }
}

export async function saveFinancialGoal(year: number, targetCents: number, userId: string) {
    await pool.query(
        `INSERT INTO financial_goals (year, target_cents, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (year) DO UPDATE SET target_cents = EXCLUDED.target_cents,
            updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [year, targetCents, userId],
    );
}
