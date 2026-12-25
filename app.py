from fastapi import FastAPI, HTTPException, Request
import secrets
from fastapi.staticfiles import StaticFiles
from contextlib import contextmanager
import sqlite3, random, time, os, json, statistics, uuid

app = FastAPI()
DB = os.getenv("DB_PATH", "demo.db")


@contextmanager
def transaction():
    con = sqlite3.connect(DB, timeout=30)
    con.row_factory = sqlite3.Row
    try:
        with con:
            con.execute("BEGIN IMMEDIATE")
            yield con
    finally:
        con.close()


def rows(c, sql, *args):
    return list(map(dict, c.execute(sql, args)))


def check(ok, message):
    if not ok:
        raise HTTPException(400, message)


import csv, io, calendar, re
from datetime import date, timedelta
from collections import defaultdict

services = [
    "Compute",
    "Storage",
    "Database",
    "Serverless",
    "Containers",
    "Network",
    "Logging",
]


def seed(c):
    c.execute(
        "CREATE TABLE IF NOT EXISTS bills(day TEXT,service TEXT,region TEXT,cost REAL)"
    )
    c.execute("CREATE TABLE IF NOT EXISTS settings(budget REAL)")
    c.execute("DELETE FROM bills")
    c.execute("DELETE FROM settings")
    c.execute("INSERT INTO settings VALUES(1600)")
    r = random.Random(2)
    for i in range(149, -1, -1):
        day = date.today() - timedelta(days=i)
        for j, s in enumerate(services):
            cost = [13, 5, 8, 3, 6, 4, 2][j] * r.uniform(0.82, 1.18)
            if (i, j) in [(4, 0), (23, 5), (47, 6)]:
                cost *= 7
            c.execute(
                "INSERT INTO bills VALUES(?,?,?,?)",
                (day.isoformat(), s, ["us-east", "eu-west"][j % 2], round(cost, 2)),
            )


def analyze(records, budget):
    total = defaultdict(float)
    past = defaultdict(list)
    alerts = []
    streak = defaultdict(int)
    previous_day = {}
    paid_pairs = set()
    first_day = records[0]["day"]
    for row in records:
        day, s, r, v = row.values()
        total[day] += v
        h = past[s, r]
        first_charge = v > 0 and (s, r) not in paid_pairs
        if first_charge:
            h.clear()
        if v > 0:
            paid_pairs.add((s, r))
        current = date.fromisoformat(day)
        daily_allowance = budget / calendar.monthrange(current.year, current.month)[1]
        # Opening balances have no earlier coverage. Subsequent new pairs
        # are visible regardless of price or pre-existing zero-dollar rows.
        if first_charge and (day != first_day or v >= daily_allowance):
            alerts.append(
                dict(**row, reason="New service / region", baseline=None, extra=None)
            )
        if not first_charge and len(h) >= 7:
            base = statistics.mean(h[-14:])
            if v > max(base * 1.65, base + 3 * statistics.pstdev(h[-14:])):
                alerts.append(
                    dict(**row, reason="Spike", baseline=base, extra=v - base)
                )
        key = s, r
        consecutive = h and (current - previous_day[key]).days == 1
        if consecutive and h[-1] > 0 and v >= 1.03 * h[-1]:
            streak[key] += 1
        else:
            streak[key] = 0
        previous_day[key] = current
        if streak[key] == 7:
            alerts.append(
                dict(**row, reason="Sustained growth", baseline=h[-7], extra=v - h[-7])
            )
        h.append(v)
    last = date.fromisoformat(max(total))
    month = last.strftime("%Y-%m")
    spent = sum(v for k, v in total.items() if k.startswith(month))
    values = list(total.values())
    daily = statistics.median(values[-14:])
    remain = calendar.monthrange(last.year, last.month)[1] - last.day
    next_month = last + timedelta(days=remain + 1)
    errors = [
        abs(values[i] - statistics.median(values[i - 14 : i]))
        for i in range(max(14, len(values) - 14), len(values))
    ]
    days = (budget - spent) / daily if daily else 1e9
    return dict(
        records=records,
        alerts=alerts[::-1],
        budget=budget,
        spent=spent,
        month=month,
        forecast=spent + daily * remain,
        nextCost=daily * calendar.monthrange(next_month.year, next_month.month)[1],
        mae=statistics.mean(errors) if errors else None,
        exhaustion=(
            "Exceeded"
            if spent >= budget
            else (
                (last + timedelta(days=__import__("math").ceil(days))).isoformat()
                if days <= remain
                else "Within budget"
            )
        ),
    )


with transaction() as c:
    if not rows(c, "SELECT name FROM sqlite_master WHERE name='bills'"):
        seed(c)


@app.post("/api/{action}")
def request(action: str, d: dict, request: Request):
    if action in ("import", "inject", "budget"):
        expected = os.environ.get("COSTGUARD_ADMIN_TOKEN", "")
        if not expected or not secrets.compare_digest(
            expected.encode(), request.headers.get("X-Admin-Token", "").encode()
        ):
            raise HTTPException(403, "Operator token required for shared changes")
    if action == "reset":
        raise HTTPException(403, "Shared data cannot be reset through HTTP")
    with transaction() as c:
        if action == "import":
            try:
                check(len(d["csv"]) <= 2000000, "CSV too large")
                bills = {}
                for row in csv.DictReader(io.StringIO(d["csv"])):
                    day = date.fromisoformat(row["day"]).isoformat()
                    s, r = row["service"], row["region"]
                    v = float(row["cost"])
                    check(
                        all(
                            re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,49}", x)
                            for x in [s, r]
                        )
                        and 0 <= v < 1e9,
                        "Invalid service, region or cost",
                    )
                    key = day, s, r
                    bills[key] = bills.get(key, 0) + v
                days = sorted({key[0] for key in bills})
                check(
                    len(days) >= 90
                    and (
                        date.fromisoformat(days[-1]) - date.fromisoformat(days[0])
                    ).days
                    == len(days) - 1,
                    "Provide at least 90 consecutive days",
                )
            except (KeyError, ValueError, TypeError, csv.Error):
                raise HTTPException(
                    400,
                    "Expected day,service,region,cost with ISO dates and numeric costs",
                )
            c.execute("DELETE FROM bills")
            c.executemany(
                "INSERT INTO bills VALUES(?,?,?,?)", [(*k, v) for k, v in bills.items()]
            )
        if action == "budget":
            v = float(d["amount"])
            check(0 < v < 1e10, "Invalid budget")
            c.execute("UPDATE settings SET budget=?", (v,))
        if action == "inject":
            c.execute(
                "UPDATE bills SET cost=cost*5+100 WHERE rowid=(SELECT rowid FROM bills ORDER BY day DESC,cost DESC LIMIT 1)"
            )
        return analyze(
            rows(c, "SELECT * FROM bills ORDER BY day"),
            c.execute("SELECT budget FROM settings").fetchone()[0],
        )


app.mount("/", StaticFiles(directory="public", html=True))
