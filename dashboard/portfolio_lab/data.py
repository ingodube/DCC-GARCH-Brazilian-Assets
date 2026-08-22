from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[2]
RESULTS_DIR = REPO_ROOT / "research-pipeline" / "resultados_DCC-GARCH-walk-forward-sharpe-btc"
PARQUET_DIR = REPO_ROOT / "dashboard" / "data" / "parquet"
POSTER_DIR = REPO_ROOT / "research-pipeline" / "Poster_SINAPE_final" / "gerados"
TEST_START = pd.Timestamp("2025-01-02")
TEST_END = pd.Timestamp("2025-12-30")
ANNUALIZATION = 252

PRIMARY_MODELS = ("Markowitz", "DCC-GARCH", "aDCC-GJR-GARCH", "aDCC-EGARCH")
FREQUENCIES = ("Estatico", "Trimestral", "Mensal")
CLASS_ORDER = ("Acao", "ETF bolsa", "FII", "ETF renda fixa", "Cambio", "Cripto")
OFFICIAL_CLASS_CAPS = {
    "Acao": 0.60,
    "ETF bolsa": 0.30,
    "FII": 0.25,
    "ETF renda fixa": 0.25,
    "Cambio": 0.20,
    "Cripto": 0.25,
}
OFFICIAL_ASSET_CAP = 0.25
COST_BPS = {
    "baixo": {"Acao": 5, "ETF bolsa": 5, "ETF renda fixa": 5, "FII": 10, "Cambio": 2, "Cripto": 20},
    "base": {"Acao": 10, "ETF bolsa": 10, "ETF renda fixa": 10, "FII": 25, "Cambio": 5, "Cripto": 50},
    "alto": {"Acao": 20, "ETF bolsa": 20, "ETF renda fixa": 20, "FII": 50, "Cambio": 10, "Cripto": 100},
}


def _read_csv(name: str, dates: tuple[str, ...] = ()) -> pd.DataFrame:
    path = RESULTS_DIR / name
    parquet_path = PARQUET_DIR / f"{path.stem}.parquet"
    if parquet_path.exists():
        frame = pd.read_parquet(parquet_path)
    elif path.exists():
        frame = pd.read_csv(path, low_memory=False)
    else:
        raise FileNotFoundError(f"Analytical source not found as Parquet or CSV: {parquet_path} / {path}")
    for column in dates:
        frame[column] = pd.to_datetime(frame[column])
    return frame


@lru_cache(maxsize=None)
def assets() -> pd.DataFrame:
    frame = _read_csv("universo_ativos.csv").copy()
    frame["asset_index"] = np.arange(len(frame))
    return frame


@lru_cache(maxsize=None)
def schedule() -> pd.DataFrame:
    return _read_csv("calendario_rebalanceamentos.csv", ("rebalance_date", "application_end"))


@lru_cache(maxsize=None)
def cdi() -> pd.Series:
    frame = _read_csv("cdi_teste.csv", ("date",))
    frame = frame[(frame["date"] >= TEST_START) & (frame["date"] <= TEST_END)]
    return frame.set_index("date")["CDI"].astype(float)


@lru_cache(maxsize=None)
def simple_returns() -> pd.DataFrame:
    frame = _read_csv("retornos_log_alinhados.csv", ("date",))
    frame = frame[(frame["date"] >= TEST_START) & (frame["date"] <= TEST_END)].copy()
    values = np.expm1(frame.drop(columns="date").astype(float).to_numpy())
    result = pd.DataFrame(values, index=frame["date"], columns=assets()["asset"].tolist())
    result.index.name = "date"
    return result


@lru_cache(maxsize=None)
def covariance_long() -> pd.DataFrame:
    return _read_csv("covariancias_previstas.csv", ("rebalance_date",))


@lru_cache(maxsize=128)
def covariance(frequency: str, date: str, model: str) -> np.ndarray:
    frame = covariance_long()
    selected = frame[
        (frame["frequency"] == frequency)
        & (frame["rebalance_date"] == pd.Timestamp(date))
        & (frame["covariance_model"] == model)
    ]
    names = assets()["asset"].tolist()
    matrix = selected.pivot(index="asset_i", columns="asset_j", values="covariance_annual")
    matrix = matrix.reindex(index=names, columns=names).astype(float)
    values = matrix.to_numpy()
    # The official artifact stores the upper triangle, including the diagonal.
    values = np.where(np.isnan(values), values.T, values)
    if np.isnan(values).any():
        raise ValueError(f"Incomplete covariance matrix for {frequency}, {date}, {model}")
    return (values + values.T) / 2


@lru_cache(maxsize=None)
def priors() -> pd.DataFrame:
    return _read_csv("priors_black_litterman.csv", ("rebalance_date",))


@lru_cache(maxsize=512)
def expected_returns(frequency: str, date: str, model: str, mean_id: str) -> np.ndarray:
    frame = priors()
    selected = frame[
        (frame["frequency"] == frequency)
        & (frame["rebalance_date"] == pd.Timestamp(date))
        & (frame["covariance_model"] == model)
        & (frame["mean_id"] == mean_id)
    ][["asset", "posterior_expected_return"]].drop_duplicates("asset")
    selected = selected.set_index("asset").reindex(assets()["asset"])
    if selected["posterior_expected_return"].isna().any():
        raise ValueError(f"Expected returns unavailable for {frequency}, {date}, {model}, {mean_id}")
    return selected["posterior_expected_return"].astype(float).to_numpy()


@lru_cache(maxsize=None)
def cdi_annual() -> pd.Series:
    frame = _read_csv("diagnostico_retornos_esperados.csv", ("rebalance_date",))
    return frame.drop_duplicates("rebalance_date").set_index("rebalance_date")["cdi_annual"].astype(float)


@lru_cache(maxsize=None)
def official_metrics() -> pd.DataFrame:
    return _read_csv("metricas_carteiras.csv")


@lru_cache(maxsize=None)
def official_daily() -> pd.DataFrame:
    return _read_csv("retornos_diarios_carteiras.csv", ("date",))


@lru_cache(maxsize=None)
def official_weights() -> pd.DataFrame:
    return _read_csv("pesos_alvo.csv", ("rebalance_date", "application_end"))


@lru_cache(maxsize=None)
def official_risk() -> pd.DataFrame:
    return _read_csv("risco_previsto_realizado.csv", ("rebalance_date", "application_end"))


@lru_cache(maxsize=None)
def official_frontiers() -> pd.DataFrame:
    return _read_csv("fronteiras_eficientes.csv", ("rebalance_date",))


@lru_cache(maxsize=None)
def bootstrap() -> pd.DataFrame:
    return _read_csv("testes_significancia_bootstrap.csv")


@lru_cache(maxsize=None)
def validation() -> pd.DataFrame:
    return _read_csv("validacao_geral.csv")


@lru_cache(maxsize=None)
def bitcoin_components() -> pd.DataFrame:
    frame = _read_csv("bitcoin_preco_componentes.csv", ("date",))
    return frame[(frame["date"] >= TEST_START) & (frame["date"] <= TEST_END)].copy()


@lru_cache(maxsize=None)
def inflation_benchmarks() -> pd.DataFrame:
    return _read_csv("benchmarks_inflacao_diarios.csv", ("date",))


def available_means() -> list[str]:
    values = priors()["mean_id"].dropna().drop_duplicates().tolist()
    preferred = [value for value in values if value.startswith("BL_")]
    return sorted(preferred)


def official_strategy(model: str, frequency: str, mean_id: str, cost: str) -> str:
    frame = official_metrics()
    selected = frame[
        (frame["covariance_model"] == model)
        & (frame["frequency"] == frequency)
        & (frame["mean_id"] == mean_id)
        & (frame["constraint"] == "principal_cap25")
        & (frame["optimization_cost"] == cost)
    ]
    if selected.empty:
        raise ValueError(f"Official strategy unavailable: {model}, {frequency}, {mean_id}, {cost}")
    return str(selected.iloc[0]["strategy_id"])


def official_result(model: str, frequency: str, mean_id: str, cost: str) -> dict[str, pd.DataFrame | pd.Series]:
    strategy_id = official_strategy(model, frequency, mean_id, cost)
    metrics = official_metrics().loc[official_metrics()["strategy_id"] == strategy_id].iloc[0]
    daily = official_daily().loc[official_daily()["strategy_id"] == strategy_id].copy()
    weights = official_weights().loc[official_weights()["strategy_id"] == strategy_id].copy()
    return {"strategy_id": strategy_id, "metrics": metrics, "daily": daily, "weights": weights}


def benchmark_daily() -> pd.DataFrame:
    ids = ["CDI", "IPCA_mais_6"]
    frame = official_daily()
    return frame[frame["strategy_id"].isin(ids)].copy()
