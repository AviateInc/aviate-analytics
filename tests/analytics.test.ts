import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildAnalytics, summarize } from "../server/analytics";
import { fixtures } from "../server/fixtures";
test("wins divided by decided opportunities, excluding passes and open", () => {
    const rows = [
        ...fixtures.filter((r) => r.status === "won").slice(0, 2),
        ...fixtures.filter((r) => r.status === "lost").slice(0, 1),
        ...fixtures.filter((r) => r.status === "passed").slice(0, 4),
    ];
    assert.equal(summarize(rows).winRate, 2 / 3);
    assert.equal(summarize(rows).submitted, 3);
});
test("empty decisions are null, not a misleading zero rate", () =>
    assert.equal(summarize([]).winRate, null));
test("date filters and totals reconcile across specialists", () => {
    const result = buildAnalytics(fixtures, "2026-08-01", "2026-08-31");
    assert.equal(result.quotes.length, 24);
    assert.equal(
        result.specialists.reduce((a, b) => a + b.awarded, 0),
        result.summary.awarded,
    );
    assert.ok(result.quotes.every((r) => r.quoteDate.startsWith("2026-08")));
});
