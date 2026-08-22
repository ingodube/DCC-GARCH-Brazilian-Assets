# Python reference engine

This directory contains the authoritative Python replay used to validate the public **Portfolio Comparison Dashboard**. R remains the source of the saved forecasts; Python reads the compact Parquet layer, solves the net maximum-Sharpe problem with CVXPY/Clarabel, and reconciles weights, turnover, costs, returns, wealth, and risk diagnostics.

The Dash interface is retained as a local reference implementation. The public GitHub Pages application lives in `../web` and runs the equivalent conic program with SCS WebAssembly.

## Commands

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python scripts\export_web_data.py
.\.venv\Scripts\python scripts\validate_locales.py
.\.venv\Scripts\ruff check .
.\.venv\Scripts\pytest -q
.\.venv\Scripts\python scripts\verify_web_parity.py
.\.venv\Scripts\python app.py
```

The data adapter prefers `data/parquet` and falls back to the complete R CSV directory when it exists. Locale catalogs in `locales/` are shared directly by the React build. English is canonical; `pt-BR` must contain the same semantic keys and template variables.
