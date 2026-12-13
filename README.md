# Support health dashboard

A customer success manager asked which accounts to call this week, which topics keep coming back, and whether the queue is inside the times we promised. This page answers that from a synthetic ticket file, and it shows the SQL.

**Live:** https://support-health-dashboard.vercel.app

The companies are invented. The file is `tickets.json`, seed 14, frozen at 13 December 2026, 18:00. On that unfiltered file the page counts **210 tickets, 24 accounts, 45 still open, and 41.4% late** (87 tickets). Fieldnote Labs is the lowest health score. Those figures are calculated from the file, not typed into the page.

## What you can try

- Read the four numbers, then the paragraph under them. That paragraph is the briefing, in the words you could say out loud.
- Filter to Enterprise, or to P1, and watch the health scores recalculate. A score is about the tickets you are looking at.
- Open an account row. Below 60 is at risk, 60 to 79 is watch, 80 and above is healthy.
- Read the green note. It is the sentence for the lowest score in the current filter, written for someone who does not want the formula first.
- Open "The SQL behind the page" and switch queries. The status line says whether those SQL totals match a direct count of the file.

## How the score works

Start at 100.

- Subtract 5 for each open ticket, and 8 more for each open P1.
- Subtract up to 40 as the share of late tickets rises. If half the tickets are late, that is 20 points off.
- Subtract 10 for each rating point below 4.
- Subtract 6 if 12 or more tickets arrived in the last 30 days of the sample.

Cap the result between 0 and 100. This is a rule of thumb for a weekly call list. It is not a model that predicts churn.

Promises used for "late": P1 in 4 hours, P2 in 8, P3 in 24, P4 in 72. A closed ticket is late when the close took longer than that. An open ticket is late when it is already older than that, measured against the frozen clock. Open tickets are left out of the average close time. Counting them as zero would make the team look faster than it is.

## Setup

Python 3.9 or newer is enough. No install step.

```bash
python -m http.server 8080
```

Open http://localhost:8080. Fetching `tickets.json` fails if you double-click `index.html`, because the browser blocks that request from a local file.

Regenerate the same file:

```bash
python scripts/generate_tickets.py
```

That command also runs `sql/queries.sql` in SQLite and prints the health bands. The browser runs the same queries with [AlaSQL](https://github.com/AlaSQL/alasql) 4.6.9.

## Issues I hit and how I solved them

- **`plan` is a keyword in AlaSQL.** The accounts query ran in SQLite and then failed in the browser with a parse error on `plan`. I renamed the column to `plan_name` so one query file runs in both places.
- **Opening the page as a file showed nothing.** `fetch` cannot read a sibling JSON file from `file://`. The page says so, and the setup above uses a local server. Vercel serves the files over HTTP, so the deployed page does not have this problem.
- **A single average close time was misleading.** P4 how-to tickets take many hours on purpose, and they hid the P2 misses. The page shows the average next to each priority's promise. On this file, closed P2 tickets average about 9.3 hours against an 8 hour promise, while closed P1 tickets sit inside 4 hours.
- **Late is not only a slow close.** 43 of the 87 late tickets are still open past the promise. The other 44 were closed late. The briefing separates those, so a manager does not "fix speed" when the queue was never picked up.
- **The watch band is almost empty.** One account lands between 60 and 79. The rest are clearly fine or clearly behind. I left that split in place instead of tuning the weights until the chart looked even.

## What I would improve

- Replace the sample with a real export, behind access control.
- Let the manager save the call note on the account.
- Add the week before, so a spike is compared with a normal week instead of only drawn as a bar.

## Stack

HTML, CSS, and JavaScript. SQL in `sql/queries.sql`. The generator is Python. No account is created and nothing is sent to a server except the CDN request for AlaSQL and the fonts.
