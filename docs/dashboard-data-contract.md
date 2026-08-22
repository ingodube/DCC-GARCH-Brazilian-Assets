# Dashboard data and internationalization contract

## Source hierarchy

1. `research-pipeline/resultados_DCC-GARCH-walk-forward-sharpe-btc/` is the complete local analytical source of truth; the versioned `dashboard/data/parquet/` subset is its compact publication layer.
2. The published poster in `output/pdf/Pôster_SINAPE_final.pdf` defines the compact official narrative.
3. `dashboard/portfolio_lab/data.py` reads, aligns and reconstructs those artifacts without changing them.
4. `dashboard/portfolio_lab/optimizer.py` produces reference user-defined scenarios.
5. `dashboard/scripts/export_web_data.py` deterministically creates versioned static JSON shards for `web/public/data/`.
6. `web/src/scs-problem.ts` and the Web Worker solve the same cone in the browser; `dashboard/scripts/verify_web_parity.py` enforces the cross-language tolerances.

The default family must remain within `5e-6` maximum absolute weight difference and `2e-5` Sharpe difference from the corresponding official R results for all four primary methods. A scenario is blocked before optimization when the sum of effective class capacities cannot reach 100%.

## Scenario contract

`ScenarioRequest` contains a covariance model, frequency, expected-return prior, cost scenario, per-asset cap and ordered class caps. Language is deliberately absent. The dashboard uses DCC-GARCH as the canonical internal request model after the user-facing selector was removed. `ScenarioResult` contains weights, trades, daily returns, performance and risk metrics, binding constraints, solver diagnostics, validation results and the deterministic scenario identifier.

`ScenarioFamilyResult` contains one `ScenarioResult` for each member of `PRIMARY_MODELS` and a family identifier derived from every shared analytical setting. `run_scenario_family()` must solve and validate the complete family before the comparison store is published. This atomic boundary prevents pages containing methods calculated from different settings. Public pages and downloads consume the family directly; they never render `official_result` or a selected-result store.

The overview performance chart has a strict six-trace contract: four solid portfolio-method traces in fixed order, followed by dashed CDI and IPCA+6% benchmark traces. BOVA11 and official/original scenario traces are not part of this public comparison. All cumulative-return traces begin at 0%.

The stable analytical daily export concatenates the four family results and prepends `covariance_model`. Allocation weights use the most recent rebalance for each method, while HHI and cost metrics retain their backtest-level definitions.

Internally, all dates, percentages and currencies stay typed. Localization occurs only at the presentation boundary. Analytical CSV exports retain stable English column names for downstream BI integration.

## Static publication contract

- GitHub Pages serves only the contents of `web/dist`; it does not execute Python or R.
- All JavaScript, JSON, CSS, Plotly, and SCS/WASM assets are built locally and hosted on the same GitHub Pages origin. Runtime calls to CDNs, APIs, databases, paid hosts, and external solvers are prohibited.
- Frequency shards are lazy-loaded; the core payload contains the default precomputed family as a first-render fallback.
- A worker publishes a new family only after all four methods solve and validate. Errors preserve the preceding family.
- The scenario cache key excludes language. URL locale takes precedence over browser storage.
- The manifest records schema version, source hashes, file hashes, byte sizes, and analytical counts.

## Internationalization contract

- English is the editorial source and default locale.
- `pt-BR` must contain exactly the same semantic keys.
- Visible prose, labels, graph titles, accessibility text, error messages and narratives belong in `dashboard/locales/`.
- Tickers, CDI, HHI, VaR, ES, DCC-GARCH and Black-Litterman remain unchanged.
- Template fields must match across locales.
- `?lang=` takes precedence over local browser storage.
- Changing locale must never invoke the optimizer or modify scenario/navigation state.

Run `dashboard/scripts/validate_locales.py` in CI whenever application code or locale catalogs change.
