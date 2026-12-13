-- name: kpis
-- title: Queue, speed, and breaches
SELECT
  COUNT(*) AS tickets,
  SUM(CASE WHEN status <> 'resolved' THEN 1 ELSE 0 END) AS open_tickets,
  ROUND(AVG(CASE WHEN status = 'resolved' THEN resolution_hours END), 1) AS avg_resolution_hours,
  SUM(sla_breached) AS breaches,
  ROUND(100.0 * SUM(sla_breached) / COUNT(*), 1) AS breach_pct
FROM tickets;

-- name: volume
-- title: Tickets opened by week
SELECT week_start, COUNT(*) AS tickets
FROM tickets
GROUP BY week_start
ORDER BY week_start;

-- name: resolution
-- title: Resolution time by priority, resolved tickets only
SELECT
  priority,
  COUNT(*) AS resolved,
  ROUND(AVG(resolution_hours), 1) AS avg_hours,
  MAX(sla_target_hours) AS sla_target_hours,
  SUM(sla_breached) AS breaches
FROM tickets
WHERE status = 'resolved'
GROUP BY priority
ORDER BY priority;

-- name: categories
-- title: Tickets by category
SELECT category, COUNT(*) AS tickets
FROM tickets
GROUP BY category
ORDER BY tickets DESC;

-- name: accounts
-- title: Inputs for the account health score
SELECT
  account_name,
  plan_name,
  COUNT(*) AS tickets,
  SUM(CASE WHEN status <> 'resolved' THEN 1 ELSE 0 END) AS open_tickets,
  SUM(open_p1) AS open_p1,
  SUM(sla_breached) AS breaches,
  SUM(recent) AS recent_tickets,
  ROUND(AVG(CASE WHEN status = 'resolved' THEN resolution_hours END), 1) AS avg_hours,
  ROUND(AVG(csat), 2) AS avg_csat
FROM tickets
GROUP BY account_name, plan_name
ORDER BY account_name;

-- name: recent_tickets
-- title: Newest tickets in the current filter
SELECT
  id,
  created_at,
  account_name,
  priority,
  category,
  subject,
  status,
  sla_breached
FROM tickets
ORDER BY created_at DESC;
