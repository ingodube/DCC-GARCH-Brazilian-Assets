# Which model best balances risk and return?

Compare gains, losses and diversification in a Brazilian portfolio using four strategies tested on the same 2025 market path. Begin with a brief introduction, configure your investment and allocation caps, then run the four-model simulation to explore returns, investment outcomes in reais, correlations and effective weights. The bilingual public application runs entirely in the browser.

[Open the interactive dashboard](https://ingodube.github.io/DCC-GARCH-Brazilian-Assets/?lang=en)

## Executive experience

After a valid simulation, the results matrix compares net return, annualized volatility, maximum drawdown, Sharpe above CDI and daily VaR 95%. Bold values indicate descriptive leaders at the displayed precision, including ties; they do not establish statistical superiority. A full-year 2025 BRL simulation charges one initial purchase cost and subsequent strategy rebalances. The initial investment is entered in Settings; it scales monetary outcomes without changing optimization. Three computed conclusions are reserved for the one-page PDF. The correlation map uses saved forecast dates rather than interpolating daily correlations. CSV, PNG, a one-page PDF and versioned filtered links are generated locally.

[Reproduce the derived analysis](notebooks/portfolio_insights.ipynb) · [Derived analytics and sharing contract](docs/executive-dashboard-contract.md)

## Main products

- **Interactive dashboard:** customize asset-class and per-asset caps, rebalancing frequency, expected-return method, and transaction-cost assumptions. Every update recalculates Markowitz, DCC-GARCH, aDCC-EGARCH, and aDCC-GJR-GARCH as one atomic comparison.
- **Research poster (Portuguese):** [view the compiled A0 poster](poster%20(PT-BR)/poster_dcc_garch_brazilian_assets.pdf).
- **Reproducible analytical pipeline:** rebuild forecasts and backtests from the R scripts, generate compact Parquet assets with Python, and verify the browser solver against CVXPY/Clarabel.

## What this project demonstrates

The repository connects statistical research with a deployable market-intelligence product:

- **R** performs walk-forward estimation, data alignment, covariance forecasting, and the authoritative backtest.
- **Python** provides the read-only analytical adapter, CVXPY/Clarabel reference optimizer, transaction-cost replay, metric reconciliation, and deterministic web-data export.
- **TypeScript and React** implement the responsive bilingual interface and client-side scenario state.
- **SCS WebAssembly** solves the same second-order cone maximum-Sharpe formulation in a Web Worker, so no portfolio inputs leave the browser.
- **Plotly.js** provides interactive performance, allocation, and risk visualizations.
- **Parquet and versioned JSON manifests** keep the public data layer compact, auditable, and independent from the full research workspace.
- **Yahoo Finance, Coinbase Exchange, and Banco Central do Brasil** are the upstream market-data sources used by the R pipeline; the published application makes no runtime API calls.

## Portfolio methods

All methods share the same expected-return inputs, constraints, transaction costs, holding periods, and realized 2025 return path. They differ in how portfolio risk and dependence are estimated:

| Method | Risk calibration |
|---|---|
| Markowitz | Static sample covariance |
| DCC-GARCH | Dynamic conditional correlation with GARCH margins |
| aDCC-EGARCH | Asymmetric dynamic correlation with EGARCH margins |
| aDCC-GJR-GARCH | Asymmetric dynamic correlation with GJR-GARCH margins |

The optimizer maximizes expected net Sharpe relative to CDI under long-only, asset-level, and asset-class limits. Estimated trading costs are charged to the amount traded at each rebalance, and portfolio weights drift with realized returns between rebalances.

## Key findings

For the default static 2025 out-of-sample comparison, net cumulative return ranges from **22.35% to 23.50%**, annualized volatility from **12.05% to 12.89%**, and Sharpe relative to CDI from **0.63 to 0.68**. The dynamic-covariance methods improve risk-forecast calibration in the supporting analysis, but realized performance differences are modest and do not support a claim of universal model superiority. Results are specific to the tested universe, period, constraints, synthetic BTC-BRL construction, and cost assumptions.

The most important operational conclusions are equally practical:

1. Expensive econometric estimation should be separated from interactive allocation. The dashboard consumes versioned forecasts instead of refitting DCC models after every click.
2. The four methods must be solved atomically. A failed method never leaves the interface showing results from mixed configurations.
3. Localization belongs at the presentation boundary. Language changes preserve filters and reuse the same cached analytical result.
4. Cross-language parity tests are essential when moving optimization from Clarabel to WebAssembly. The current gates allow at most `5e-4` per weight, `5e-5` cumulative return, and `5e-4` volatility or Sharpe difference.
5. A static deployment can remain analytically interactive. The public site contains its JavaScript, data, and WASM assets and requires no paid URL, backend, database, or external runtime service.

## Architecture

```text
Yahoo Finance + Coinbase + Banco Central
                    │
                    ▼
          R walk-forward pipeline
                    │
           forecasts and backtests
                    │
             compact Parquet
                    │
        ┌───────────┴───────────┐
        ▼                       ▼
Python/CVXPY reference     React/TypeScript
and deterministic export   Plotly.js + SCS WASM
        │                       │
        └────── parity tests ───┘
                                │
                         GitHub Pages
```

## Run locally

### Static public application

```powershell
cd web
npm install
npm run dev
```

Open `http://127.0.0.1:4173/DCC-GARCH-Brazilian-Assets/?lang=en`.

### Python reference dashboard

```powershell
cd dashboard
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python app.py
```

## Reproduce and validate

```powershell
cd dashboard
.\.venv\Scripts\python scripts\export_web_data.py
.\.venv\Scripts\python scripts\validate_locales.py
.\.venv\Scripts\ruff check .
.\.venv\Scripts\pytest -q
.\.venv\Scripts\python scripts\verify_web_parity.py
.\.venv\Scripts\python -m scripts.verify_insights_parity

cd ..\web
npm ci
npm run lint
npm test
npm run build
```

The GitHub Actions workflow repeats these checks, rebuilds the static package, and deploys `web/dist` to GitHub Pages.

## Repository guide

- `research-pipeline/` — essential R analysis, backtest outputs, and poster sources.
- `dashboard/` — Python/Dash reference implementation, compact Parquet layer, locales, tests, and exporters.
- `web/` — public React/TypeScript dashboard, Web Worker, WebAssembly optimizer, tests, and static data.
- `docs/` — analytical, internationalization, deployment, and visual-design contracts.
- `poster (PT-BR)/` — the compiled Portuguese poster and its presentation note.

## Disclaimer

This is a research dashboard. Simulated historical performance is not investment advice and does not guarantee future results.
