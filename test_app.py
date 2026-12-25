import os, tempfile, time

with tempfile.TemporaryDirectory() as folder:
    os.environ["DB_PATH"] = folder + "/test.db"
    import app
    from fastapi.testclient import TestClient

    client = TestClient(app.app)

    def call(action, **kwargs):
        result = client.post("/api/" + action, json=dict(user="test", **kwargs))
        assert result.status_code == 200, result.text
        return result.json()

    assert client.post("/api/reset", json={"user": "admin"}).status_code == 403
    for operation in ("inject", "budget", "import"):
        assert client.post("/api/" + operation, json={}).status_code == 403
    os.environ["COSTGUARD_ADMIN_TOKEN"] = "test-only"
    client.headers["X-Admin-Token"] = "test-only"
    start = time.perf_counter()
    a = call("state")
    assert len(a["alerts"]) == 3
    assert len(call("inject")["alerts"]) == 4
    assert call("budget", amount=1)["exhaustion"] == "Exceeded"
    assert client.post("/api/import", json={"csv": "bad"}).status_code == 400
    call("budget", amount=1600)
    raw = "day,service,region,cost\n" + "\n".join(
        t["day"] + ",Compute,east,10" for t in a["records"] if t["service"] == "Compute"
    )
    b = call("import", csv=raw)
    assert b["mae"] == 0 and not b["alerts"]
    print(
        "150 days, three baseline spikes and one injection detected. Constant series MAE = 0"
    )
    print("Elapsed seconds excluding startup", round(time.perf_counter() - start, 3))

    def series(costs):
        from datetime import date, timedelta

        return [
            dict(
                day=(date(2025, 1, 1) + timedelta(days=i)).isoformat(),
                service="Compute",
                region="east",
                cost=v,
            )
            for i, v in enumerate(costs)
        ]

    sample = series([10] * 90)
    sample.append(dict(day=sample[-1]["day"], service="GPU", region="west", cost=5000))
    cold = app.analyze(sample, 10000)["alerts"]
    assert len(cold) == 1 and cold[0]["baseline"] is None and cold[0]["extra"] is None
    for charge in (0.01, 37, 900, 999, 1000, 5000):
        added = series([10] * 90)
        added.extend(
            dict(day=v["day"], service="GPU", region="west", cost=charge)
            for v in added[-10:]
        )
        added.sort(key=lambda row: row["day"])
        found = app.analyze(added, 10000)["alerts"]
        assert len(found) == 1 and found[0]["cost"] == charge
    assert len(app.analyze(series([0] * 40 + [900] * 50), 10000)["alerts"]) == 1
    assert len(app.analyze(series([900] * 90), 10000)["alerts"]) == 1
    assert not app.analyze(series([900] * 90), 31000)["alerts"]
    assert not app.analyze(series([0] * 90), 10000)["alerts"]
    assert len(app.analyze(series([100] * 90), 3100)["alerts"]) == 1
    assert not app.analyze(series([99.99] * 90), 3100)["alerts"]
    print("New charges, zero history and budget-relative opening balances passed")
    print("First high charge identified without inventing a savings estimate")

    growth = series([10 * 1.04**i for i in range(30)])
    alerts = app.analyze(growth, 5000)["alerts"]
    assert len(alerts) == 1 and alerts[0]["reason"] == "Sustained growth"
    assert alerts[0]["day"] == "2025-01-08"
    assert not app.analyze(growth[:4] + growth[5:11], 5000)["alerts"]
    print("4% daily growth detected once, missing days break the run")

    # March has 31 days. February 28 is the last observation.
    clean = series([10] * 59)
    baseline = app.analyze(clean, 1600)
    clean[-1]["cost"] = 500
    shocked = app.analyze(clean, 1600)
    assert baseline["nextCost"] == shocked["nextCost"] == 310
    assert shocked["spent"] == 770 and shocked["mae"] == 35
    print(
        "One $500 observation keeps the March forecast at $310 and actual February spend at $770"
    )
