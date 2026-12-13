#!/usr/bin/env python3
"""Write a synthetic support-ticket file and check the SQL still runs.

Seed 14 keeps the file stable. These are invented companies, not customers.
The health score here must match healthScore() in app.js.
"""

from __future__ import annotations

import json
import random
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
END = datetime(2026, 12, 13, 18, 0, 0)
START = END - timedelta(days=84)
RECENT_FROM = END - timedelta(days=30)
SEED = 14

SLA_HOURS = {"P1": 4, "P2": 8, "P3": 24, "P4": 72}

ACCOUNTS = [
    ("Harbor & Co", "Enterprise", "at_risk"),
    ("Fieldnote Labs", "Growth", "at_risk"),
    ("Orbit Freight", "Enterprise", "at_risk"),
    ("Westferry Markets", "Growth", "at_risk"),
    ("Redoak Insurance", "Enterprise", "at_risk"),
    ("Quarry Software", "Enterprise", "at_risk"),
    ("Veldt Energy", "Enterprise", "at_risk"),
    ("Paperkite Studio", "Starter", "watch"),
    ("Marlowe Legal", "Enterprise", "watch"),
    ("Sable Analytics", "Enterprise", "watch"),
    ("Atlas Municipal", "Enterprise", "watch"),
    ("Halcyon Travel", "Growth", "watch"),
    ("Lowland Mutual", "Enterprise", "watch"),
    ("Northwind Goods", "Growth", "healthy"),
    ("Brightline Clinics", "Enterprise", "healthy"),
    ("Copperlane Retail", "Growth", "healthy"),
    ("Kindred Schools", "Starter", "healthy"),
    ("Lumen Pay", "Growth", "healthy"),
    ("Pebble HR", "Starter", "healthy"),
    ("Juniper Books", "Starter", "healthy"),
    ("Tinyloom Crafts", "Starter", "healthy"),
    ("Nimbus Kitchens", "Growth", "healthy"),
    ("Moss & Grain", "Starter", "healthy"),
    ("Cinder Post", "Growth", "healthy"),
]

BANDS = {
    "at_risk": {
        "count": (11, 16),
        "priorities": [("P1", 0.22), ("P2", 0.34), ("P3", 0.30), ("P4", 0.14)],
        "open_rate": 0.34,
        "slow": 1.65,
        "csat": (2.2, 3.6),
        "categories": [
            ("API errors", 0.26),
            ("Billing", 0.18),
            ("Performance", 0.16),
            ("Login and access", 0.14),
            ("Integrations", 0.12),
            ("Onboarding", 0.06),
            ("Data export", 0.05),
            ("How-to", 0.03),
        ],
    },
    "watch": {
        "count": (7, 11),
        "priorities": [("P1", 0.08), ("P2", 0.28), ("P3", 0.40), ("P4", 0.24)],
        "open_rate": 0.16,
        "slow": 1.05,
        "csat": (3.3, 4.3),
        "categories": [
            ("How-to", 0.18),
            ("Login and access", 0.16),
            ("Billing", 0.16),
            ("Onboarding", 0.14),
            ("Integrations", 0.12),
            ("API errors", 0.10),
            ("Data export", 0.08),
            ("Performance", 0.06),
        ],
    },
    "healthy": {
        "count": (4, 8),
        "priorities": [("P1", 0.03), ("P2", 0.14), ("P3", 0.48), ("P4", 0.35)],
        "open_rate": 0.07,
        "slow": 0.62,
        "csat": (4.2, 5.0),
        "categories": [
            ("How-to", 0.30),
            ("Onboarding", 0.18),
            ("Billing", 0.14),
            ("Login and access", 0.12),
            ("Data export", 0.10),
            ("Integrations", 0.08),
            ("API errors", 0.05),
            ("Performance", 0.03),
        ],
    },
}

PRODUCT = {
    "Billing": "Billing",
    "Login and access": "Inbox",
    "API errors": "Public API",
    "Onboarding": "Inbox",
    "Performance": "Health scores",
    "Data export": "Health scores",
    "Integrations": "Public API",
    "How-to": "Inbox",
}

SUBJECTS = {
    "Billing": [
        "Invoice total does not match the plan",
        "Need a PDF of last month's invoice",
        "Card charge failed at renewal",
        "Tax line looks wrong on the latest invoice",
    ],
    "Login and access": [
        "Admin cannot invite a teammate",
        "SSO redirect sends the user back to login",
        "User locked out after a password reset",
        "New teammate does not see the account",
    ],
    "API errors": [
        "POST /v1/tickets returns 401 with a new key",
        "List tickets returns 429 during the morning import",
        "Webhook deliveries stopped after a URL change",
        "Sandbox key works and the live key does not",
    ],
    "Onboarding": [
        "Checklist stuck on invite your team",
        "Sample data did not appear after signup",
        "First admin never got the welcome email",
        "Workspace name was saved and then reverted",
    ],
    "Performance": [
        "Health page takes more than ten seconds to open",
        "Weekly chart is blank for this account",
        "Export spins and then times out",
        "Dashboard numbers disagree with the ticket list",
    ],
    "Data export": [
        "CSV is missing tickets closed last week",
        "Export arrives empty for one workspace",
        "Date column is in the wrong timezone",
        "Need the same columns the dashboard uses",
    ],
    "Integrations": [
        "Slack alerts stopped on Friday",
        "CRM sync creates a second company record",
        "Imported tickets land in the wrong category",
        "Connection test passes and the hourly sync fails",
    ],
    "How-to": [
        "How do I add a teammate as view only",
        "Where do I see the promised response time",
        "Can I reopen a ticket we already closed",
        "How do I turn off the weekly email",
    ],
}

BASE_HOURS = {
    "P1": (0.4, 5.0),
    "P2": (1.0, 12.0),
    "P3": (2.0, 30.0),
    "P4": (4.0, 80.0),
}


def pick(rng: random.Random, pairs: list[tuple[str, float]]) -> str:
    labels, weights = zip(*pairs)
    return rng.choices(list(labels), weights=list(weights), k=1)[0]


def health_score(open_tickets, open_p1, breaches, tickets, avg_csat, recent) -> int:
    """Rule of thumb. Not a churn model.

    Start at 100.
    - 5 points off for each open ticket
    - 8 more for each open P1
    - up to 40 points off as the breach rate rises (half the tickets late is -20)
    - 10 points off for each CSAT point below 4
    - 6 points off when 12 or more tickets arrived in the last 30 days
    """
    if not tickets:
        return 100
    score = 100.0
    score -= open_tickets * 5
    score -= open_p1 * 8
    score -= (breaches / tickets) * 40
    if avg_csat is not None and avg_csat < 4:
        score -= (4 - avg_csat) * 10
    if recent >= 12:
        score -= 6
    return int(max(0, min(100, round(score))))


def band_for(score: int) -> str:
    if score >= 80:
        return "Healthy"
    if score >= 60:
        return "Watch"
    return "At risk"


def build(rng: random.Random) -> list[dict]:
    rows: list[dict] = []
    sequence = 24001
    for name, plan, band_name in ACCOUNTS:
        band = BANDS[band_name]
        count = rng.randint(*band["count"])
        for _ in range(count):
            day_offset = rng.randint(0, 83)
            hour = rng.randint(8, 18)
            priority = pick(rng, band["priorities"])
            if priority == "P1" and rng.random() < 0.2:
                hour = rng.choice([6, 7, 20, 21, 22])
            created = datetime(START.year, START.month, START.day) + timedelta(
                days=day_offset,
                hours=hour,
                minutes=rng.choice([2, 8, 14, 21, 27, 33, 40, 46, 52, 58]),
            )
            if created > END:
                created = END - timedelta(hours=rng.randint(1, 6))
            category = pick(rng, band["categories"])
            age_hours = max(0.3, (END - created).total_seconds() / 3600)
            target = SLA_HOURS[priority]
            low, high = BASE_HOURS[priority]
            raw = rng.uniform(low, high) * band["slow"] * rng.uniform(0.85, 1.15)
            force_open = rng.random() < band["open_rate"] or raw >= age_hours
            if force_open:
                status = "pending" if rng.random() < 0.35 else "open"
                resolved_at = None
                hours = None
                csat = None
                breached = 1 if age_hours > target else 0
            else:
                status = "resolved"
                hours = round(raw, 2)
                resolved_at = (created + timedelta(hours=hours)).strftime("%Y-%m-%d %H:%M")
                breached = 1 if hours > target else 0
                csat = None
                if rng.random() < 0.78:
                    lo, hi = band["csat"]
                    csat = round(min(5.0, max(1.0, rng.triangular(lo, hi, (lo + hi) / 2))), 1)
            monday = created - timedelta(days=created.weekday())
            rows.append(
                {
                    "id": f"T-{sequence}",
                    "created_at": created.strftime("%Y-%m-%d %H:%M"),
                    "resolved_at": resolved_at,
                    "week_start": monday.strftime("%Y-%m-%d"),
                    "priority": priority,
                    "category": category,
                    "product": PRODUCT[category],
                    "channel": pick(rng, [("email", 0.52), ("chat", 0.33), ("phone", 0.15)]),
                    "account_name": name,
                    "plan_name": plan,
                    "subject": rng.choice(SUBJECTS[category]),
                    "status": status,
                    "resolution_hours": hours,
                    "sla_target_hours": target,
                    "sla_breached": breached,
                    "csat": csat,
                    "recent": 1 if created >= RECENT_FROM else 0,
                    "open_p1": 1 if priority == "P1" and status != "resolved" else 0,
                }
            )
            sequence += 1
    rows.sort(key=lambda row: row["created_at"], reverse=True)
    return rows


def check_sql(rows: list[dict]) -> None:
    schema = (ROOT / "sql" / "schema.sql").read_text(encoding="utf-8")
    text = (ROOT / "sql" / "queries.sql").read_text(encoding="utf-8")
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.executescript(schema)
    columns = list(rows[0].keys())
    placeholders = ",".join("?" for _ in columns)
    connection.executemany(
        f"INSERT INTO tickets ({','.join(columns)}) VALUES ({placeholders})",
        [tuple(row[column] for column in columns) for row in rows],
    )
    blocks = []
    current: list[str] = []
    name = None
    for line in text.splitlines():
        if line.startswith("-- name:"):
            if name and current:
                blocks.append((name, "\n".join(current)))
            name = line.split(":", 1)[1].strip()
            current = []
        elif not line.startswith("-- title:"):
            current.append(line)
    if name and current:
        blocks.append((name, "\n".join(current)))
    print("SQL checks")
    for query_name, sql in blocks:
        result = connection.execute(sql).fetchall()
        print(f"  {query_name}: {len(result)} rows")
    connection.close()


def summarize(rows: list[dict]) -> None:
    by_account: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        by_account[row["account_name"]].append(row)
    print(f"tickets {len(rows)} accounts {len(by_account)}")
    open_count = sum(1 for row in rows if row["status"] != "resolved")
    breaches = sum(row["sla_breached"] for row in rows)
    resolved_hours = [row["resolution_hours"] for row in rows if row["resolution_hours"] is not None]
    avg_hours = sum(resolved_hours) / len(resolved_hours)
    print(f"open {open_count} breaches {breaches} avg_resolution_hours {avg_hours:.1f}")
    bands = {"Healthy": 0, "Watch": 0, "At risk": 0}
    scored = []
    for name, group in by_account.items():
        csat_values = [row["csat"] for row in group if row["csat"] is not None]
        avg_csat = sum(csat_values) / len(csat_values) if csat_values else None
        score = health_score(
            sum(1 for row in group if row["status"] != "resolved"),
            sum(row["open_p1"] for row in group),
            sum(row["sla_breached"] for row in group),
            len(group),
            avg_csat,
            sum(row["recent"] for row in group),
        )
        label = band_for(score)
        bands[label] += 1
        scored.append((score, label, group[0]["plan_name"], name))
    print("bands", bands)
    scored.sort()
    for score, label, plan_name, name in scored:
        print(f"  {score:3} {label:8} {plan_name:12} {name}")


def main() -> None:
    rng = random.Random(SEED)
    rows = build(rng)
    for row in rows:
        if row["status"] == "resolved" and row["resolution_hours"] is None:
            raise SystemExit(f"{row['id']} is resolved without hours")
        if row["status"] != "resolved" and row["resolution_hours"] is not None:
            raise SystemExit(f"{row['id']} is open with hours")
    destination = ROOT / "tickets.json"
    destination.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {destination}")
    check_sql(rows)
    summarize(rows)


if __name__ == "__main__":
    main()
