import { pool } from "./client";
try {
    await pool.query(`CREATE TABLE IF NOT EXISTS opportunities (
    id text PRIMARY KEY CHECK (id LIKE 'DEMO-%'), quote_no text NOT NULL,
    specialist text NOT NULL, customer text NOT NULL,
    status text NOT NULL CHECK (status IN ('won','lost','open','passed')),
    quote_date date NOT NULL, value_cents integer NOT NULL CHECK (value_cents >= 0),
    profit_cents integer NOT NULL, observed_at timestamptz NOT NULL DEFAULT now()
  )`);
    console.log("Demo schema ready");
} finally {
    await pool.end();
}
