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

    assert client.post("/api/reset", json={"user":"admin"}).status_code == 403
    for operation in ("inject","budget","import"):
        assert client.post("/api/"+operation,json={}).status_code==403
    os.environ["COSTGUARD_ADMIN_TOKEN"]="test-only"
    client.headers["X-Admin-Token"]="test-only"
    start = time.perf_counter()
    a = call("state")
    assert len(a["alerts"]) == 3
    assert len(call("inject")["alerts"]) == 4
    assert call("budget", amount=1)["exhaustion"] == "Exceeded"
    assert client.post("/api/import", json={"csv": "bad"}).status_code == 400
    raw = "day,service,region,cost\n" + "\n".join(
        t["day"] + ",Compute,east,10" for t in a["records"] if t["service"] == "Compute"
    )
    b = call("import", csv=raw)
    assert b["mae"] == 0 and not b["alerts"]
    print(
        "150 days, three baseline spikes and one injection detected. Constant series MAE = 0"
    )
    print("Elapsed seconds excluding startup", round(time.perf_counter() - start, 3))
