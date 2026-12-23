import { pgTable, text, integer, date, timestamp } from "drizzle-orm/pg-core";

export const opportunities = pgTable("opportunities", {
    id: text("id").primaryKey(),
    quoteNo: text("quote_no").notNull(),
    specialist: text("specialist").notNull(),
    customer: text("customer").notNull(),
    status: text("status", { enum: ["won", "lost", "open", "passed"] }).notNull(),
    quoteDate: date("quote_date").notNull(),
    valueCents: integer("value_cents").notNull(),
    profitCents: integer("profit_cents").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
});
