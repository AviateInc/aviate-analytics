import { pool } from "./client";
try {
    await pool.query(`CREATE TABLE IF NOT EXISTS opportunities (
    id text PRIMARY KEY CHECK (id LIKE 'DEMO-%'), quote_no text NOT NULL,
    specialist text NOT NULL, customer text NOT NULL,
    status text NOT NULL CHECK (status IN ('won','lost','open','passed')),
    quote_date date NOT NULL, value_cents integer NOT NULL CHECK (value_cents >= 0),
    profit_cents integer NOT NULL, observed_at timestamptz NOT NULL DEFAULT now()
  )`);
    await pool.query(`CREATE SCHEMA IF NOT EXISTS analytics_history;
      CREATE TABLE IF NOT EXISTS analytics_history.daily_reports (
        report_day date PRIMARY KEY,
        captured_at timestamptz NOT NULL,
        report bytea NOT NULL
      )`);
    console.log("Analytics schemas ready");
} finally {
    await pool.end();
}
