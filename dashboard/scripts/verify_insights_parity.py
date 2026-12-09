"""Compare independent Python and browser implementations without changing research artifacts."""

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np

from portfolio_lab import data, insights
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family
from scripts.export_web_data import clean, export_core


def main():
    core = export_core()
    families = []
    for frequency, exclude in [("Estatico", False), ("Mensal", False), ("Trimestral", True)]:
        caps = data.OFFICIAL_CLASS_CAPS.copy()
        if exclude:
            caps["Cripto"] = 0
        families.append(
            run_scenario_family(
                ScenarioRequest.create("DCC-GARCH", frequency, "BL_moderado_liquidez", "base", 0.25, caps)
            ).to_payload()
        )
    covariance = data.covariance("Estatico", "2025-01-02", "DCC-GARCH")
    payload = clean(dict(core=core, families=families, covariance=covariance.reshape(-1).tolist()))
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "input.json"
        path.write_text(json.dumps(payload), encoding="utf-8")
        output = subprocess.check_output(
            [
                shutil.which("node"),
                str(data.REPO_ROOT / "web/node_modules/tsx/dist/cli.mjs"),
                str(data.REPO_ROOT / "web/scripts/derived-parity.ts"),
                str(path),
            ],
            text=True,
            encoding="utf-8",
        )
    browser = json.loads(output)
    for family, results in zip(families, browser["simulations"], strict=True):
        for result in results:
            expected = insights.simulate(family, result["model"], result["start"], 100000)
            for key in ["final_value", "net_gain", "max_drawdown", "max_drawdown_amount"]:
                np.testing.assert_allclose(result[key], expected[key], atol=1e-5, rtol=1e-9)
            np.testing.assert_allclose(result["first_cost"], expected["daily"][0]["transaction_cost"], atol=1e-10)
    np.testing.assert_allclose(
        browser["classes"], [r["classes"] for r in insights.holdings(families[0], "DCC-GARCH")], atol=1e-10
    )
    assets = data.assets()["asset"].tolist()[:6]
    np.testing.assert_allclose(
        browser["correlation"], insights.correlations("Estatico", "2025-01-02", "DCC-GARCH", assets), atol=1e-9
    )
    print("Python/TypeScript derived parity passed: 48 entry simulations, drift and correlations.")


if __name__ == "__main__":
    main()
