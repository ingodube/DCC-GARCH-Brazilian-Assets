# Executive analytics, sharing and reproducibility

The four methods use the existing 2025 family. Derived views never fit models or alter optimization results. `web/src/insights.ts` and `dashboard/portfolio_lab/insights.py` implement the same formulas. Run `python -m scripts.verify_insights_parity` from `dashboard/`; the comparison covers 48 entries across static, monthly and quarterly/class-exclusion families, daily drift and correlation normalization.

## Entry simulation and weights

For each date, apply a scheduled target first, then observe the day's return. Otherwise drift yesterday's weights by individual asset growth and renormalize. Effective class weights are sums of these pre-return asset weights. The entry simulator purchases those weights before the selected day's return and charges the class-weighted purchase cost once. Subsequent costs use the strategy's scheduled trades; the entry day's historical rebalance cost is replaced, not added. Portfolio costs reduce wealth uniformly and therefore do not change relative weights.

Start wealth and running peak at the user's initial capital. Return net wealth, gain, deepest proportional peak-to-trough loss, and largest BRL peak-to-trough loss. The largest proportional and absolute losses can occur on different intervals. End wealth is before liquidation and excludes additional deposits. Entry date is a valid market date in Jan 2–Dec 30, 2025; capital must be finite, positive and at most BRL 1 trillion. No extra optimization occurs.

## Forecast correlations and interpretation

Use rho(i,j) = covariance(i,j) / sqrt(variance(i) variance(j)). Covariances are annualized averages of forecast daily covariance matrices over the following holding period, not realized daily correlations or raw fitted DCC paths. The schedule provides 1, 4 or 12 forecast dates. Do not interpolate. The display includes 2–12 assets and a fixed [-1,1] scale; CSV exports include all 41×41 pairs. Allocation limits and expected-return choices do not change the saved forecast matrix.

Metric leaders are determined after rounding to the displayed precision: 0.01 percentage point for percentages and 0.01 for Sharpe. Return and Sharpe are maximized; volatility and loss-positive daily historical VaR are minimized; negative drawdown is maximized toward zero. Describe ties explicitly. Rankings are descriptive. The stored multiple-comparison bootstrap inference applies only to its actual saved comparisons, not arbitrary custom scenarios. Credit and Basel content is contextual: this application does not estimate PD/LGD/EAD, credit loss or regulatory capital.

## Filtered links and exports

Version 2 query parameters are `lang`, `v=2`, `page`, JSON `config`, and JSON `view`. View shares amount, model, assets and forecast step; entry date is fixed to the first 2025 market day and is omitted. Versions 1 and 2 open Settings for review and never execute a solver automatically. Legacy entry dates are normalized with a localized explanation. Share the last completed configuration and investment, never unsubmitted values. Invalid inputs and solver failures preserve that last complete simulation. Currency and visual state remain outside the analytical cache key.

PNG captures use local Plotly. The A4 executive brief uses local jsPDF and the bundled IBM Plex Sans regular TTF under the SIL OFL license stored beside the font. It includes a full-period family chart independently of visual zoom, settings, explanatory text, family identifier and application build date. No export requires a backend or external request. `npm run build:report` generates the Dash ES module under ignored `dashboard/assets/report/`; the standard build runs this step. The static site bundles the same source.

The HTML fallback and first interactive render introduce the planning workflow without showing numerical results. Home and Methodology are available before simulation; Home leads to Settings, where the user enters the investment and limits. Results, Allocation and Risk unlock after successful submission. Settings remain mounted while hidden. The investment is snapshotted on submission and scales the fixed full-year replay; editing it does not change displayed results until applied. Saved data coverage and application build date are separate. Inspect English and Portuguese in five standard viewports plus 125/150% equivalents after every visual stage; include exports, invalid links, infeasible and feasible configurations, and cumulative-return touch interactions. Keep measurements and screenshots under ignored `dashboard/artifacts/`.


## Mathematical presentation

`dashboard/math-equations.json` is the shared formula source. Cross-check notation with `research-pipeline/Relatorio_LaTeX/metodos_resultados.tex` and the active walk-forward R implementation. Historical documents use different EGARCH coefficient conventions and contain transcription issues; do not propagate them or edit the preserved literature to match the UI. The displayed EGARCH uses rugarch conventions: alpha multiplies the signed standardized shock and gamma multiplies centered magnitude. D contains standard deviations, not variances. Forecast matrices are converted to return units, averaged over the holding period and annualized by 252.

KaTeX, its CSS and fonts are bundled locally. Dash formula nodes use the namespaced attribute `data-portfolio-formula`, never Plotly's internal `data-math`. The shared renderer must ignore Plotly SVG text. Use inline math in symbol explanations, HTML+MathML accessibility, and display math for equations. Expanded formulas may scroll within their own bounded container on narrow screens, never overflow the page.

Dash background job arguments include a per-client UI session nonce so simultaneous browser sessions cannot consume the same DiskcacheManager job result. The nonce never enters ScenarioRequest, the analytical cache or exports.


## Feasible UI defaults

All seven initial caps are 50%, specified in `dashboard/ui-defaults.json`; historical reference requests remain separate. A cached family is keyed from its own applied request. `portfolioLimits.ts` is the shared browser implementation of effective capacity, integer slider minima and single-control clamping for React and Dash. Valid shared requests keep their caps; infeasible requests are rejected before application. UI money, language, help and bounds do not change the analytical hash.
