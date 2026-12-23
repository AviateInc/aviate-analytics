import type { Opportunity, Status } from "./analytics";
type DemoStatus = Exclude<Status, "unclassified">;
// Entirely synthetic. Names and values are not employee/customer records.
const people = ["Specialist A", "Specialist B", "Specialist C", "Specialist D"];
const customers = [
    "Sample federal agency",
    "Sample state agency",
    "Sample local department",
    "Sample public institution",
];
const states: DemoStatus[] = [
    "won",
    "open",
    "lost",
    "won",
    "passed",
    "open",
    "won",
    "lost",
    "open",
];
export const fixtures: (Opportunity & { status: DemoStatus })[] = Array.from(
    { length: 144 },
    (_, i) => {
        const month = 7 + Math.floor(i / 24),
            day = 1 + ((i * 7) % 27);
        const status = states[(i * 5 + Math.floor(i / 24)) % states.length];
        const valueCents = status === "passed" ? 0 : (((i * 1739) % 67000) + 1800) * 100;
        return {
            id: `DEMO-${i + 1}`,
            quoteNo: `DEMO-Q${1001 + i}`,
            specialist: people[(i + Math.floor(i / 10)) % 4],
            customer: customers[(i * 3) % 4],
            status,
            quoteDate: `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
            valueCents,
            profitCents: Math.round(valueCents * 0.17),
        };
    },
);
