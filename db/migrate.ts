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
    await pool.query(`CREATE TABLE IF NOT EXISTS app_users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        issuer text NOT NULL,
        subject text NOT NULL,
        email text NOT NULL,
        display_name text NOT NULL,
        email_verified boolean NOT NULL DEFAULT false,
        disabled_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (issuer, subject)
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash text PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES app_users(id),
        encrypted_tokens text NOT NULL,
        roles text[] NOT NULL DEFAULT '{}',
        oidc_sid text,
        token_expires_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
    CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS auth_sessions_provider_sid ON auth_sessions(oidc_sid) WHERE oidc_sid IS NOT NULL;
    CREATE TABLE IF NOT EXISTS auth_logout_events (
        issuer text NOT NULL,
        jti text NOT NULL,
        issued_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
        received_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (issuer, jti)
    );
    CREATE INDEX IF NOT EXISTS auth_logout_events_expiry ON auth_logout_events(expires_at);`);
    await pool.query(`CREATE TABLE IF NOT EXISTS source_imports (
        source text PRIMARY KEY CHECK (source IN ('quotewerks', 'tracker')),
        run_id uuid NOT NULL DEFAULT gen_random_uuid(),
        state text NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed')),
        requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        requested_by uuid REFERENCES app_users(id),
        started_at timestamptz,
        finished_at timestamptz
    );`);
    await pool.query(`CREATE TABLE IF NOT EXISTS financial_goals (
        year integer PRIMARY KEY CHECK (year >= 2000),
        target_cents bigint NOT NULL CHECK (target_cents BETWEEN 1 AND 1000000000000),
        updated_by uuid NOT NULL REFERENCES app_users(id),
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );`);
    console.log("Analytics schemas ready");
} finally {
    await pool.end();
}
