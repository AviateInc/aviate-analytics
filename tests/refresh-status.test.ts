import { strict as assert } from "node:assert";
import { test } from "node:test";
import { pacificClock, snapshotStatus } from "../server/refresh-status";

test("source freshness uses each Pacific refresh time and its grace period", () => {
    const yesterday = "2026-12-27T14:00:00.000Z";
    const beforeTrackerDeadline = new Date("2026-12-28T12:19:00.000Z");
    assert.deepEqual(snapshotStatus(yesterday, "quoteWerks", beforeTrackerDeadline), {
        state: "stale",
        expectedDate: "2026-12-28",
    });
    assert.deepEqual(snapshotStatus(yesterday, "tracker", beforeTrackerDeadline), {
        state: "current",
        expectedDate: "2026-12-27",
    });
    assert.deepEqual(snapshotStatus(yesterday, "tracker", new Date("2026-12-28T12:20:00.000Z")), {
        state: "stale",
        expectedDate: "2026-12-28",
    });
});

test("source freshness handles missing data and calendar boundaries", () => {
    const nearYearEnd = new Date("2027-01-01T07:50:00.000Z");
    assert.deepEqual(pacificClock(nearYearEnd), { day: "2026-12-31", minuteOfDay: 23 * 60 + 50 });
    assert.deepEqual(snapshotStatus(null, "tracker", nearYearEnd), {
        state: "missing",
        expectedDate: "2026-12-31",
    });
    assert.equal(
        snapshotStatus("2026-07-02T08:00:00.000Z", "tracker", new Date("2026-07-02T12:00:00.000Z"))
            .state,
        "current",
    );
});
