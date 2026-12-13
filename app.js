const LINKS = {
  guide: "https://support-health-guide.vercel.app",
  api: "https://api-response-lab.vercel.app",
  logs: "https://log-error-troubleshooter.vercel.app",
  faq: "https://support-faq-desk.vercel.app",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const state = { rows: [], queries: [], showAll: false, activeQuery: "kpis" };

function healthScore(openTickets, openP1, breaches, tickets, avgCsat, recent) {
  if (!tickets) return 100;
  let score = 100;
  score -= openTickets * 5;
  score -= openP1 * 8;
  score -= (breaches / tickets) * 40;
  if (avgCsat != null && avgCsat < 4) score -= (4 - avgCsat) * 10;
  if (recent >= 12) score -= 6;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function bandFor(score) {
  if (score >= 80) return "Healthy";
  if (score >= 60) return "Watch";
  return "At risk";
}

function pillClass(band) {
  if (band === "Healthy") return "healthy";
  if (band === "Watch") return "watch";
  return "risk";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function clear(node) {
  node.replaceChildren();
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function shortDate(value) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function shortDay(value) {
  const [, month, day] = value.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}

function clock(value) {
  return `${shortDate(value)}, ${value.slice(11, 16)}`;
}

function parseQueries(text) {
  return text.split(/\n(?=-- name:)/).map((block) => {
    const name = (block.match(/-- name:\s*(\S+)/) || [])[1];
    const title = (block.match(/-- title:\s*(.+)/) || [])[1] || name;
    const sql = block.split("\n").filter((line) => !line.startsWith("--")).join("\n").trim();
    return { name, title, sql };
  }).filter((query) => query.name && query.sql);
}

function filters() {
  return {
    priority: document.querySelector("#priority").value,
    plan: document.querySelector("#plan").value,
    product: document.querySelector("#product").value,
    account: document.querySelector("#account").value.trim().toLowerCase(),
  };
}

function filteredRows() {
  const chosen = filters();
  return state.rows.filter((row) => {
    if (chosen.priority !== "all" && row.priority !== chosen.priority) return false;
    if (chosen.plan !== "all" && row.plan_name !== chosen.plan) return false;
    if (chosen.product !== "all" && row.product !== chosen.product) return false;
    if (chosen.account && !row.account_name.toLowerCase().includes(chosen.account)) return false;
    return true;
  });
}

function loadTable(rows) {
  alasql("DROP TABLE IF EXISTS tickets");
  alasql("CREATE TABLE tickets");
  if (rows.length) alasql("INSERT INTO tickets SELECT * FROM ?", [rows]);
}

function runQuery(name, rows) {
  const query = state.queries.find((item) => item.name === name);
  if (!query) throw new Error(`Missing query ${name}`);
  if (!rows.length) return [];
  loadTable(rows);
  return alasql(query.sql);
}

function scoreAccounts(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    if (!groups.has(row.account_name)) groups.set(row.account_name, []);
    groups.get(row.account_name).push(row);
  });
  return [...groups.values()].map((group) => {
    const ratings = group.filter((row) => row.csat != null).map((row) => row.csat);
    const closed = group.filter((row) => row.resolution_hours != null);
    const categories = {};
    group.forEach((row) => {
      categories[row.category] = (categories[row.category] || 0) + 1;
    });
    const top = Object.entries(categories).sort((a, b) => b[1] - a[1])[0][0];
    const openTickets = group.filter((row) => row.status !== "resolved").length;
    const openP1 = group.reduce((sum, row) => sum + row.open_p1, 0);
    const breaches = group.reduce((sum, row) => sum + row.sla_breached, 0);
    const recent = group.reduce((sum, row) => sum + row.recent, 0);
    return {
      account_name: group[0].account_name,
      plan_name: group[0].plan_name,
      tickets: group.length,
      open_tickets: openTickets,
      open_p1: openP1,
      breaches,
      recent,
      avg_hours: closed.length ? closed.reduce((sum, row) => sum + row.resolution_hours, 0) / closed.length : null,
      avg_csat: ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null,
      score: healthScore(openTickets, openP1, breaches, group.length, ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null, recent),
      top,
    };
  }).sort((a, b) => a.score - b.score || b.tickets - a.tickets);
}

function kpiFromRows(rows) {
  const closed = rows.filter((row) => row.resolution_hours != null);
  const breaches = rows.reduce((sum, row) => sum + row.sla_breached, 0);
  return {
    tickets: rows.length,
    open_tickets: rows.filter((row) => row.status !== "resolved").length,
    avg_resolution_hours: closed.length ? closed.reduce((sum, row) => sum + row.resolution_hours, 0) / closed.length : null,
    breaches,
    breach_pct: rows.length ? (100 * breaches) / rows.length : 0,
  };
}

function renderKpis(rows) {
  const kpis = kpiFromRows(rows);
  const cards = [
    ["Tickets", kpis.tickets, "In the current filter"],
    ["Still open", kpis.open_tickets, "No close time yet"],
    ["Average close", kpis.avg_resolution_hours == null ? "—" : `${kpis.avg_resolution_hours.toFixed(1)} h`, "Closed tickets only"],
    ["Late", `${kpis.breach_pct.toFixed(1)}%`, `${kpis.breaches} missed the promise`],
  ];
  const mount = document.querySelector("#kpis");
  clear(mount);
  cards.forEach(([label, value, hint]) => {
    const card = el("article", "kpi");
    card.append(el("div", "label", label), el("div", "value", String(value)), el("div", "hint", hint));
    mount.append(card);
  });
}

function renderInsights(rows) {
  const mount = document.querySelector("#insights");
  clear(mount);
  if (!rows.length) {
    mount.append(el("p", null, "No tickets match these filters, so there is nothing to brief."));
    return;
  }
  const kpis = kpiFromRows(rows);
  const openLate = rows.filter((row) => row.sla_breached && row.status !== "resolved").length;
  const byPriority = {};
  rows.filter((row) => row.resolution_hours != null).forEach((row) => {
    if (!byPriority[row.priority]) byPriority[row.priority] = { hours: 0, count: 0, target: row.sla_target_hours };
    byPriority[row.priority].hours += row.resolution_hours;
    byPriority[row.priority].count += 1;
  });
  const latePriorities = Object.entries(byPriority)
    .filter(([, value]) => value.hours / value.count > value.target)
    .map(([priority, value]) => {
      const article = String(value.target).startsWith("8") ? "an" : "a";
      return `${priority} averages ${(value.hours / value.count).toFixed(1)} hours against ${article} ${value.target} hour promise`;
    });
  const accounts = scoreAccounts(rows);
  const worst = accounts[0];
  const categories = {};
  rows.forEach((row) => {
    categories[row.category] = (categories[row.category] || 0) + 1;
  });
  const rankedTopics = Object.entries(categories).sort((a, b) => b[1] - a[1]);
  const topicLeaders = rankedTopics.filter(([, count]) => count === rankedTopics[0][1]);
  const topicSentence = topicLeaders.length > 1
    ? `${topicLeaders.map(([name]) => name).join(" and ")} are tied for the most common topic (${topicLeaders[0][1]} tickets each).`
    : `The most common topic is ${topicLeaders[0][0]} (${topicLeaders[0][1]} tickets).`;
  const sentences = [
    `${kpis.tickets} tickets in view, ${kpis.open_tickets} still open. ${kpis.breaches} missed the time we promised (${kpis.breach_pct.toFixed(1)}%). ${openLate} of those late tickets are still open, so the queue is part of the miss, not only the tickets already closed.`,
    latePriorities.length
      ? `Looking only at closed tickets, ${latePriorities.join("; ")}.`
      : "Every priority's closed tickets are inside the promised time. The late ones are mostly still sitting open.",
    `${topicSentence} ${worst.account_name} is the first call: ${bandFor(worst.score).toLowerCase()}, score ${worst.score}.`,
  ];
  sentences.forEach((sentence) => mount.append(el("p", null, sentence)));
}

function renderBars(mount, items, labelOf, valueOf, wide) {
  clear(mount);
  if (!items.length) {
    mount.append(el("p", null, "Nothing to chart for this filter."));
    return;
  }
  const max = Math.max(...items.map(valueOf));
  items.forEach((item) => {
    const value = valueOf(item);
    const row = el("div", wide ? "bar-row wide" : "bar-row");
    row.append(el("span", "bar-label", labelOf(item)));
    const track = el("span", "bar-track");
    const fill = el("span", "bar-fill");
    fill.style.width = `${max ? (value / max) * 100 : 0}%`;
    track.append(fill);
    row.append(track, el("span", "bar-value", String(value)));
    mount.append(row);
  });
}

function renderResolution(rows) {
  const mount = document.querySelector("#resolution");
  clear(mount);
  let result = [];
  try {
    result = runQuery("resolution", rows);
  } catch (error) {
    mount.append(el("p", null, `The resolution query failed: ${error.message}`));
    return;
  }
  if (!result.length) {
    mount.append(el("p", null, "No closed tickets in this filter."));
    return;
  }
  const table = document.createElement("table");
  table.innerHTML = "<caption class='visually-hidden'>Close time by priority</caption><thead><tr><th scope='col'>Priority</th><th scope='col'>Promise</th><th scope='col'>Closed</th><th scope='col'>Average</th><th scope='col'>Late closes</th></tr></thead>";
  const body = document.createElement("tbody");
  result.forEach((row) => {
    const average = num(row.avg_hours);
    const target = num(row.sla_target_hours);
    const tr = document.createElement("tr");
    const verdict = el("td", average > target ? "over" : "ok", average > target ? `${average.toFixed(1)} h, over` : `${average.toFixed(1)} h, inside`);
    [row.priority, `${target} h`, row.resolved, null, row.breaches].forEach((value, index) => {
      if (index === 3) tr.append(verdict);
      else tr.append(el("td", null, String(value)));
    });
    body.append(tr);
  });
  table.append(body);
  mount.append(table);
}

function tellTheCsm(account) {
  const band = bandFor(account.score);
  const late = Math.round((account.breaches / account.tickets) * 100);
  const rating = account.avg_csat == null ? "no ratings yet" : `an average rating of ${account.avg_csat.toFixed(1)} out of 5`;
  const urgent = account.open_p1
    ? `${account.open_p1} of them ${account.open_p1 === 1 ? "is a P1" : "are P1s"}, which we promise to handle inside 4 hours`
    : "none of them are P1s";
  const action = band === "At risk" ? "I would call them today" : band === "Watch" ? "I would send a check-in this week" : "I would leave them on the normal cadence";
  return `${account.account_name} is ${band.toLowerCase()}, score ${account.score} out of 100. ${account.open_tickets} ${account.open_tickets === 1 ? "ticket is" : "tickets are"} still open, and ${urgent}. ${late}% of their tickets missed the promised time, and they left ${rating}. The topic that comes up most is ${account.top}. ${action}, and I would start there.`;
}

function renderHealth(rows) {
  const body = document.querySelector("#health tbody");
  const say = document.querySelector("#csm");
  clear(body);
  clear(say);
  const accounts = scoreAccounts(rows);
  if (!accounts.length) {
    say.append(el("p", null, "No accounts in this filter."));
    return;
  }
  const who = el("p", "who", "What I would tell a customer success manager");
  say.append(who, el("p", null, tellTheCsm(accounts[0])));
  accounts.forEach((account) => {
    const band = bandFor(account.score);
    const tr = document.createElement("tr");
    const scoreCell = document.createElement("td");
    scoreCell.append(el("span", `pill ${pillClass(band)}`, `${account.score} ${band}`));
    const cells = [
      account.account_name,
      account.plan_name,
      null,
      String(account.open_tickets),
      String(account.open_p1),
      `${account.breaches} of ${account.tickets}`,
      account.avg_hours == null ? "—" : `${account.avg_hours.toFixed(1)} h`,
      account.avg_csat == null ? "—" : account.avg_csat.toFixed(1),
      account.top,
    ];
    cells.forEach((value, index) => {
      if (index === 2) tr.append(scoreCell);
      else tr.append(el("td", null, value));
    });
    body.append(tr);
  });
}

function renderTickets(rows) {
  const mount = document.querySelector("#tickets");
  clear(mount);
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const visible = state.showAll ? sorted : sorted.slice(0, 6);
  mount.append(el("p", "section-note", `Showing ${visible.length} of ${sorted.length}.`));
  const list = el("div", "ticket-list");
  visible.forEach((row) => {
    const item = el("article", "ticket");
    const subject = el("div");
    subject.append(el("strong", null, row.subject));
    subject.append(el("div", null, `${row.account_name} · ${row.category} · ${row.priority}`));
    const flag = el("div", null, row.status === "resolved" ? "Closed" : row.sla_breached ? "Open and late" : "Open");
    item.append(el("div", "id", `${row.id}\n${clock(row.created_at)}`.split("\n")[0]));
    const id = item.querySelector(".id");
    id.append(document.createElement("br"), document.createTextNode(clock(row.created_at)));
    item.append(subject, flag);
    list.append(item);
  });
  mount.append(list);
  if (sorted.length > 6) {
    const button = el("button", "secondary", state.showAll ? "Show fewer" : "Show all");
    button.type = "button";
    button.addEventListener("click", () => {
      state.showAll = !state.showAll;
      renderTickets(filteredRows());
    });
    mount.append(button);
  }
}

function renderSql(rows) {
  const pick = document.querySelector("#query-pick");
  const current = pick.value || state.activeQuery;
  clear(pick);
  state.queries.forEach((query) => {
    const option = el("option", null, query.title);
    option.value = query.name;
    pick.append(option);
  });
  pick.value = state.queries.some((query) => query.name === current) ? current : state.queries[0].name;
  state.activeQuery = pick.value;
  const query = state.queries.find((item) => item.name === state.activeQuery);
  document.querySelector("#query-text").textContent = query.sql;
  const mount = document.querySelector("#query-result");
  clear(mount);
  try {
    const result = runQuery(query.name, rows);
    if (!result.length) {
      mount.append(el("p", null, "The query ran and returned no rows."));
      return;
    }
    const shown = result.slice(0, 12);
    const table = document.createElement("table");
    const head = document.createElement("tr");
    Object.keys(shown[0]).forEach((key) => head.append(el("th", null, key)));
    const thead = document.createElement("thead");
    thead.append(head);
    const body = document.createElement("tbody");
    shown.forEach((row) => {
      const tr = document.createElement("tr");
      Object.values(row).forEach((value) => tr.append(el("td", null, value == null ? "—" : String(value))));
      body.append(tr);
    });
    table.append(thead, body);
    mount.append(table);
    if (result.length > shown.length) {
      mount.append(el("p", "section-note", `Showing ${shown.length} of ${result.length} rows.`));
    }
  } catch (error) {
    mount.append(el("p", null, `That query failed: ${error.message}`));
  }
}

function checkSql(rows) {
  const status = document.querySelector("#status");
  if (!rows.length) {
    status.textContent = "No tickets match, so the SQL totals are empty on purpose.";
    status.className = "status";
    return;
  }
  if (typeof alasql === "undefined") {
    status.textContent = "The SQL library did not load. Charts below use the file directly. Refresh once the network is back.";
    status.className = "status warn";
    return;
  }
  try {
    const sqlKpis = runQuery("kpis", rows)[0];
    const jsKpis = kpiFromRows(rows);
    const sameTickets = num(sqlKpis.tickets) === jsKpis.tickets;
    const sameOpen = num(sqlKpis.open_tickets) === jsKpis.open_tickets;
    const sameBreaches = num(sqlKpis.breaches) === jsKpis.breaches;
    if (sameTickets && sameOpen && sameBreaches) {
      status.textContent = "SQL matches the file on ticket count, open tickets, and late tickets.";
      status.className = "status";
    } else {
      status.textContent = "The SQL totals and the file totals disagree. Trust the file until that query is fixed.";
      status.className = "status warn";
    }
  } catch (error) {
    status.textContent = `SQL could not run (${error.message}). The charts are counted from the file instead.`;
    status.className = "status warn";
  }
}

function render() {
  const rows = filteredRows();
  const dates = state.rows.map((row) => row.created_at).sort();
  document.querySelector("#window").textContent = dates.length
    ? `Sample from ${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}. Open tickets are aged against 13 December 2026, 18:00.`
    : "The sample file was empty.";
  renderKpis(rows);
  renderInsights(rows);
  let volume = [];
  let categories = [];
  try {
    volume = runQuery("volume", rows);
    categories = runQuery("categories", rows);
  } catch (error) {
    document.querySelector("#status").textContent = `A chart query failed: ${error.message}`;
  }
  renderBars(document.querySelector("#volume"), volume, (row) => shortDay(row.week_start), (row) => num(row.tickets));
  renderResolution(rows);
  renderBars(document.querySelector("#categories"), categories, (row) => row.category, (row) => num(row.tickets), true);
  renderHealth(rows);
  renderTickets(rows);
  renderSql(rows);
  checkSql(rows);
}

function related() {
  const mount = document.querySelector("#related");
  const items = [
    ["Getting-started guide", LINKS.guide],
    ["API error lab", LINKS.api],
    ["Log troubleshooter", LINKS.logs],
    ["FAQ bot", LINKS.faq],
  ];
  items.forEach(([label, href], index) => {
    if (index) mount.append(document.createTextNode(" · "));
    const link = el("a", null, label);
    link.href = href;
    mount.append(link);
  });
}

async function main() {
  related();
  const status = document.querySelector("#status");
  try {
    const [ticketsResponse, queryResponse] = await Promise.all([
      fetch("tickets.json"),
      fetch("sql/queries.sql"),
    ]);
    if (!ticketsResponse.ok || !queryResponse.ok) {
      throw new Error(`HTTP ${ticketsResponse.status} / ${queryResponse.status}`);
    }
    state.rows = await ticketsResponse.json();
    state.queries = parseQueries(await queryResponse.text());
  } catch (error) {
    status.textContent = `Could not load the sample (${error.message}). Start a local server in this folder with: python -m http.server 8080. Opening the file directly blocks the fetch.`;
    status.className = "status warn";
    return;
  }
  document.querySelector("#filters").addEventListener("input", () => {
    state.showAll = false;
    render();
  });
  document.querySelector("#reset").addEventListener("click", () => {
    document.querySelector("#filters").reset();
    state.showAll = false;
    render();
  });
  document.querySelector("#query-pick").addEventListener("change", (event) => {
    state.activeQuery = event.target.value;
    renderSql(filteredRows());
  });
  render();
}

main();
