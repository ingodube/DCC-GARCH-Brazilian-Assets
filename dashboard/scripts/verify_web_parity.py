from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np

from portfolio_lab import data
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family

WEB_DIR = data.REPO_ROOT / "web"
TOLERANCES = {"weight": 5e-4, "cumulative": 5e-5, "metric": 5e-4}


def request(config: dict) -> ScenarioRequest:
    return ScenarioRequest.create(
        covariance_model="DCC-GARCH",
        frequency=config["frequency"],
        mean_id=config["mean_id"],
        cost_scenario=config["cost_scenario"],
        asset_cap=config["asset_cap"],
        class_caps=config["class_caps"],
    )


def main() -> None:
    ui = json.loads((data.REPO_ROOT / "dashboard" / "ui-defaults.json").read_text(encoding="utf-8"))
    cases = [
        {"name": "ui_50_percent", "config": {"frequency": "Estatico", "mean_id": "BL_moderado_liquidez", "cost_scenario": "base", "asset_cap": ui["asset_cap_percent"]/100, "class_caps": {c: ui["class_cap_percent"]/100 for c in data.CLASS_ORDER}}},
        {"name": "default", "config": {"frequency": "Estatico", "mean_id": "BL_moderado_liquidez", "cost_scenario": "base", "asset_cap": 0.25, "class_caps": data.OFFICIAL_CLASS_CAPS}},
        {"name": "exclude_crypto", "config": {"frequency": "Estatico", "mean_id": "BL_moderado_liquidez", "cost_scenario": "base", "asset_cap": 0.25, "class_caps": {**data.OFFICIAL_CLASS_CAPS, "Cripto": 0.0}}},
        {"name": "custom_quarterly", "config": {"frequency": "Trimestral", "mean_id": "BL_defensivo_igual", "cost_scenario": "baixo", "asset_cap": 0.20, "class_caps": {"Acao": 0.55, "ETF bolsa": 0.25, "FII": 0.20, "ETF renda fixa": 0.25, "Cambio": 0.15, "Cripto": 0.10}}},
    ]
    expected = {case["name"]: run_scenario_family(request(case["config"])).to_payload() for case in cases}
    with tempfile.TemporaryDirectory() as temp:
        input_path = Path(temp) / "cases.json"
        output_path = Path(temp) / "browser.json"
        input_path.write_text(json.dumps(cases), encoding="utf-8")
        npm = shutil.which("npm.cmd") or shutil.which("npm")
        if npm is None:
            raise RuntimeError("npm was not found on PATH")
        subprocess.run([npm, "exec", "--", "tsx", "scripts/parity.ts", str(input_path), str(output_path)], cwd=WEB_DIR, check=True)
        actual = json.loads(output_path.read_text(encoding="utf-8"))
    failures: list[str] = []
    for case in cases:
        name = case["name"]
        for model in data.PRIMARY_MODELS:
            left = expected[name]["results"][model]
            right = actual[name]["results"][model]
            weights_left = np.array([row["target_weight"] for row in left["weights"]], dtype=float)
            weights_right = np.array([row["target_weight"] for row in right["weights"]], dtype=float)
            weight_error = float(np.max(np.abs(weights_left - weights_right)))
            cumulative_error = abs(left["metrics"]["cumulative_return_net"] - right["metrics"]["cumulative_return_net"])
            volatility_error = abs(left["metrics"]["annualized_volatility"] - right["metrics"]["annualized_volatility"])
            sharpe_error = abs(left["metrics"]["sharpe_cdi"] - right["metrics"]["sharpe_cdi"])
            print(f"{name:18s} {model:18s} weights={weight_error:.2e} cumulative={cumulative_error:.2e} volatility={volatility_error:.2e} sharpe={sharpe_error:.2e}")
            if weight_error > TOLERANCES["weight"] or cumulative_error > TOLERANCES["cumulative"] or max(volatility_error, sharpe_error) > TOLERANCES["metric"]:
                failures.append(f"{name}/{model}: weights={weight_error:.3g}, cumulative={cumulative_error:.3g}, volatility={volatility_error:.3g}, sharpe={sharpe_error:.3g}")
    if failures:
        raise SystemExit("WebAssembly parity failed:\n" + "\n".join(failures))


if __name__ == "__main__":
    main()
