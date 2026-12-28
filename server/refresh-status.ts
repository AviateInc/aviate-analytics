const pacificCalendar = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

export const dailyRefreshMinute = { quoteWerks: 3 * 60, tracker: 3 * 60 + 20 };
const refreshGraceMinutes = 60;

export function pacificClock(date: Date) {
    const { year, month, day, hour, minute } = Object.fromEntries(
        pacificCalendar.formatToParts(date).map(({ type, value }) => [type, value]),
    );
    return { day: `${year}-${month}-${day}`, minuteOfDay: Number(hour) * 60 + Number(minute) };
}

export function snapshotStatus(
    importedAt: string | null,
    source: keyof typeof dailyRefreshMinute,
    now: Date,
) {
    const { day, minuteOfDay } = pacificClock(now);
    const expected = new Date(day + "T00:00:00Z");
    if (minuteOfDay < dailyRefreshMinute[source] + refreshGraceMinutes) {
        expected.setUTCDate(expected.getUTCDate() - 1);
    }

    const expectedDate = expected.toISOString().slice(0, 10);
    const imported = importedAt ? new Date(importedAt) : null;
    if (!imported || !Number.isFinite(imported.getTime())) {
        return { state: "missing" as const, expectedDate };
    }

    return {
        state:
            pacificClock(imported).day >= expectedDate ? ("current" as const) : ("stale" as const),
        expectedDate,
    };
}
