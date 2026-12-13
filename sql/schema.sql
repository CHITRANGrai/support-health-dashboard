-- SQLite definition of the sample ticket table.
-- The browser loads tickets.json into AlaSQL and runs sql/queries.sql.
-- resolution_hours and csat are NULL when they do not apply.

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  week_start TEXT NOT NULL,
  priority TEXT NOT NULL,
  category TEXT NOT NULL,
  product TEXT NOT NULL,
  channel TEXT NOT NULL,
  account_name TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  resolution_hours REAL,
  sla_target_hours INTEGER NOT NULL,
  sla_breached INTEGER NOT NULL,
  csat REAL,
  recent INTEGER NOT NULL,
  open_p1 INTEGER NOT NULL
);
