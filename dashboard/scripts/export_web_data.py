from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from portfolio_lab import data
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family

WEB_DATA = data.REPO_ROOT / "web" / "public" / "data"
SCHEMA_VERSION = "1.0.0"


def clean(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): clean(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [clean(item) for item in value]
    if isinstance(value, (pd.Timestamp, np.datetime64)):
        return pd.Timestamp(value).strftime("%Y-%m-%d")
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        return None if not math.isfinite(float(value)) else round(float(value), 12)
    return value


def write_json(path: Path, payload: Any) -> dict[str, Any]:
    encoded = json.dumps(clean(payload), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(encoded)
    return {
        "path": path.relative_to(WEB_DATA.parent).as_posix(),
        "bytes": len(encoded),
        "sha256": hashlib.sha256(encoded).hexdigest(),
    }


def default_request() -> ScenarioRequest:
    return ScenarioRequest.create(
        covariance_model="DCC-GARCH",
        frequency="Estatico",
        mean_id="BL_moderado_liquidez",
        cost_scenario="base",
        asset_cap=data.OFFICIAL_ASSET_CAP,
        class_caps=data.OFFICIAL_CLASS_CAPS,
    )


def export_core() -> dict[str, Any]:
    universe = data.assets()
    returns = data.simple_returns()
    benchmarks = data.benchmark_daily()
    benchmark_daily = {
        strategy: selected.sort_values("date")["wealth"].astype(float).tolist()
        for strategy, selected in benchmarks.groupby("strategy_id")
    }
    inflation = data.inflation_benchmarks().sort_values("date")
    return {
        "schema_version": SCHEMA_VERSION,
        "annualization": data.ANNUALIZATION,
        "models": list(data.PRIMARY_MODELS),
        "frequencies": list(data.FREQUENCIES),
        "class_order": list(data.CLASS_ORDER),
        "class_caps": data.OFFICIAL_CLASS_CAPS,
        "asset_cap": data.OFFICIAL_ASSET_CAP,
        "cost_bps": data.COST_BPS,
        "assets": universe[["asset", "original_ticker", "class"]].to_dict("records"),
        "dates": [date.strftime("%Y-%m-%d") for date in returns.index],
        "returns": returns.to_numpy(dtype=float).tolist(),
        "cdi": data.cdi().reindex(returns.index).astype(float).tolist(),
        "benchmarks": {
            "CDI": benchmark_daily["CDI"],
            "IPCA_mais_6": benchmark_daily["IPCA_mais_6"],
            "ipca_wealth": inflation["ipca_wealth"].astype(float).tolist(),
            "ipca_plus_6_wealth": inflation["ipca_plus_6_wealth"].astype(float).tolist(),
        },
        "means": data.available_means(),
        "default_family": run_scenario_family(default_request()).to_payload(),
    }


def export_frequency(frequency: str) -> dict[str, Any]:
    schedule = data.schedule().loc[data.schedule()["frequency"] == frequency].sort_values("rebalance_date")
    dates = [pd.Timestamp(value).strftime("%Y-%m-%d") for value in schedule["rebalance_date"]]
    cdi_annual = data.cdi_annual()
    priors: dict[str, dict[str, dict[str, list[float]]]] = {}
    covariances: dict[str, dict[str, list[float]]] = {}
    for model in data.PRIMARY_MODELS:
        priors[model] = {}
        covariances[model] = {}
        for date in dates:
            covariances[model][date] = data.covariance(frequency, date, model).reshape(-1).tolist()
        for mean_id in data.available_means():
            priors[model][mean_id] = {
                date: data.expected_returns(frequency, date, model, mean_id).tolist() for date in dates
            }
    return {
        "schema_version": SCHEMA_VERSION,
        "frequency": frequency,
        "schedule": [
            {
                "rebalance_date": pd.Timestamp(row.rebalance_date).strftime("%Y-%m-%d"),
                "application_end": pd.Timestamp(row.application_end).strftime("%Y-%m-%d"),
                "horizon": int(row.horizon),
                "cdi_annual": float(cdi_annual.loc[pd.Timestamp(row.rebalance_date)]),
            }
            for row in schedule.itertuples(index=False)
        ],
        "expected_returns": priors,
        "covariances": covariances,
    }


def main() -> None:
    WEB_DATA.mkdir(parents=True, exist_ok=True)
    core = export_core()
    preview = {"default_family": {"family_id": core["default_family"]["family_id"], "results": {m: {"metrics": r["metrics"]} for m,r in core["default_family"]["results"].items()}}}
    (data.REPO_ROOT / 'dashboard/data/executive_summary.json').write_text(json.dumps(clean(preview), separators=(',', ':')), encoding='utf-8')
    files = [write_json(WEB_DATA / "core.json", core), write_json(WEB_DATA / "summary.json", preview)]
    for frequency in data.FREQUENCIES:
        files.append(write_json(WEB_DATA / f"frequency-{frequency}.json", export_frequency(frequency)))
    sources = []
    for path in sorted(data.PARQUET_DIR.glob("*.parquet")):
        sources.append(
            {
                "path": path.relative_to(data.REPO_ROOT).as_posix(),
                "bytes": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "generated_from": "R analytical artifacts through the Python reference adapter",
        "counts": {
            "assets": len(data.assets()),
            "test_observations": len(data.simple_returns()),
            "models": len(data.PRIMARY_MODELS),
            "frequencies": len(data.FREQUENCIES),
            "expected_return_methods": len(data.available_means()),
        },
        "files": files,
        "sources": sources,
    }
    write_json(WEB_DATA / "manifest.json", manifest)
    print(json.dumps(manifest["counts"], indent=2))


if __name__ == "__main__":
    main()
