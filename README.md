# CostGuard
[Live guest demo](https://software-fieldwork.linencucumber17.chatgpt.site/CostGuard/) · [Video](https://software-fieldwork.linencucumber17.chatgpt.site/CostGuard/demo.mp4) · [Portfolio](https://software-fieldwork.linencucumber17.chatgpt.site/)

## Problem

Cloud charges can rise unnoticed until the monthly invoice arrives. CostGuard compares service costs with recent activity and estimates when spending may exceed a budget.

## Try it

Choose a 7, 30 or 90-day window. The three selectable metrics plot daily charges, cumulative spend and daily alert counts. Switch the breakdown between service and region. The forecast and monthly budget stay anchored to the latest bill even if you select a shorter window. Hover over the chart or focus it and use the arrow keys to read a value.

The browser processes sample data or simple unquoted template CSVs locally. Python persists billing data and supports full CSV parsing.

Generate an anomaly, inspect the baseline and filter the Explorer. Change the monthly budget in Forecast. Reports exports both a summary and the current dataset as CSV.

## Run locally

The server defaults to read-only. To change shared data, set COSTGUARD_ADMIN_TOKEN before launching it. Supply that value when prompted or send it in X-Admin-Token. The public browser demo works locally without this token.

Extract the archive and open a terminal inside CostGuard. With Docker Compose, run `docker compose up --build`. Open [localhost:4103](http://localhost:4103) after startup. Stop with `docker compose down`. The named volume retains the database.

For a native installation, use Python 3.12 in a fresh virtual environment and run

```sh
python -m pip install -r requirements.txt
python -m uvicorn app:app --port 4103
```

The first installation requires internet access. The default native database is demo.db in this directory. Set DB_PATH in the shell to change it. Use only sample data on a trusted local machine.

## Demo

The recording runs FastAPI with a 90-day sample. To reproduce it, import [the sample CSV](docs/accelerators.csv) in the browser demo. Compute costs $10 each day. Accelerators start at $900 per day on day 81.

[Captioned walkthrough](docs/walkthrough.mp4) · [Test output](docs/test-results.txt)

![Demo screen](docs/1.png)

## Architecture

```mermaid
flowchart LR
    Browser <-->|HTTP JSON| Server["FastAPI"]
    Server <--> SQLite
```

Each region and service uses its last 7 to 14 observations. Charges must exceed both 1.65 times the mean and the mean plus three standard deviations. The forecast extends the last 14 daily totals at their median daily rate. Each historical prediction excludes its target day. The latest billing date defines the current month.

### Data model

bills holds day, service, region and USD cost. CSV import combines duplicate day, service and region entries. settings stores the monthly USD budget.

### API

POST JSON to /api/{action}. Use state to read the current data. Shared resets are disabled. To run a fresh demo locally, stop the server and start it with DB_PATH pointing to a new file. Responses contain a dashboard snapshot unless specified. Open /docs for the route schema. inject multiplies the largest charge on the latest day by five and adds $100. budget takes amount. import accepts csv as text with day,service,region,cost headers and at least 90 consecutive dates. Import replaces all bills. Use ISO dates and numeric USD amounts.

## Results

The test found all three planted spikes across 150 days and a fourth injected charge. Daily mean absolute error was zero on a constant series. That baseline checks arithmetic and does not establish accuracy on real bills.

## Verification

Run `python -m pip install -r requirements.txt && python test_app.py`. The test uses an isolated database. Measurements are local observations and depend on hardware.

## Limitations and next steps

The simulator uses synthetic USD bills. Spikes use statistical rules. Savings estimate 50% of excess charges and do not measure utilization. Add seasonal models and utilization data before making sizing decisions.

## Authorship

OpenAI Codex assisted with implementation, testing, documentation and deployment. Commit dates are unchanged.

## First observations

After the first date, the first positive charge per service and region is reported once, even after a run of zero-cost days. For example, a service starting at $900 per day on day 81 now gets one alert even if its price stays flat. Small new charges may be routine and need triage.

A service already present on the opening day may predate the export. Flag its opening charge only if it consumes at least a full daily allowance (monthly budget divided by days in that month). With a $3,100 January budget, this is $100. Changing the budget re-evaluates those opening alerts. A flat existing service below this limit can still go unflagged. First observations have no inferred baseline or savings.

## Sustained growth

Seven consecutive daily increases of 3% or more trigger a single alert per run. A missing day or slower growth resets the counter. The baseline is the charge seven days earlier. Gradual increases below this threshold may still go unnoticed.

## Forecast sensitivity

The 14-day median resists isolated extremes. Both the forecast and rolling backtest use this estimator. A $500 day among $10 days leaves a 31-day projection at $310 while actual spend still includes the $500. The median reacts slowly to a lasting shift. This is a baseline without seasonal adjustment. 
