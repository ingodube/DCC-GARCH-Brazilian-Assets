from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, replace
from functools import lru_cache
from typing import Any

import cvxpy as cp
import numpy as np
import pandas as pd
from scipy.optimize import minimize

from . import data


@dataclass(frozen=True)
class ScenarioRequest:
    covariance_model: str = "DCC-GARCH"
    frequency: str = "Estatico"
    mean_id: str = "BL_moderado_liquidez"
    cost_scenario: str = "base"
    asset_cap: float = data.OFFICIAL_ASSET_CAP
    class_caps: tuple[tuple[str, float], ...] = tuple(data.OFFICIAL_CLASS_CAPS.items())

    @classmethod
    def create(
        cls,
        covariance_model: str,
        frequency: str,
        mean_id: str,
        cost_scenario: str,
        asset_cap: float,
        class_caps: dict[str, float],
    ) -> ScenarioRequest:
        ordered = tuple((name, float(class_caps[name])) for name in data.CLASS_ORDER)
        return cls(
            covariance_model=covariance_model,
            frequency=frequency,
            mean_id=mean_id,
            cost_scenario=cost_scenario,
            asset_cap=float(asset_cap),
            class_caps=ordered,
        )

    @property
    def caps(self) -> dict[str, float]:
        return dict(self.class_caps)

    @property
    def scenario_id(self) -> str:
        payload = json.dumps(asdict(self), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode()).hexdigest()[:12]


@dataclass
class ScenarioResult:
    scenario_id: str
    request: ScenarioRequest
    weights: pd.DataFrame
    trades: pd.DataFrame
    daily: pd.DataFrame
    metrics: dict[str, float]
    risk: pd.DataFrame
    binding_constraints: list[str]
    diagnostics: list[dict[str, Any]]
    validation: dict[str, bool]

    def to_payload(self) -> dict[str, Any]:
        def records(frame: pd.DataFrame) -> list[dict[str, Any]]:
            copy = frame.copy()
            for column in copy.select_dtypes(include=["datetime", "datetimetz"]).columns:
                copy[column] = copy[column].dt.strftime("%Y-%m-%d")
            return copy.replace({np.nan: None}).to_dict("records")

        return {
            "scenario_id": self.scenario_id,
            "request": asdict(self.request),
            "weights": records(self.weights),
            "trades": records(self.trades),
            "daily": records(self.daily),
            "metrics": self.metrics,
            "risk": records(self.risk),
            "binding_constraints": self.binding_constraints,
            "diagnostics": self.diagnostics,
            "validation": self.validation,
        }


@dataclass
class ScenarioFamilyResult:
    family_id: str
    selected_model: str
    results: dict[str, ScenarioResult]

    @property
    def selected(self) -> ScenarioResult:
        return self.results[self.selected_model]

    def to_payload(self) -> dict[str, Any]:
        return {
            "family_id": self.family_id,
            "selected_model": self.selected_model,
            "results": {model: result.to_payload() for model, result in self.results.items()},
        }


def validate_request(request: ScenarioRequest) -> tuple[bool, float]:
    if request.asset_cap <= 0 or request.asset_cap > 1:
        return False, 0.0
    universe = data.assets()
    capacity = 0.0
    for class_name in data.CLASS_ORDER:
        count = int((universe["class"] == class_name).sum())
        cap = request.caps.get(class_name, 0.0)
        if cap < 0 or cap > 1:
            return False, capacity
        capacity += min(cap, count * request.asset_cap)
    return capacity >= 1 - 1e-9, capacity


def _positive_definite(matrix: np.ndarray) -> tuple[np.ndarray, float]:
    symmetric = (matrix + matrix.T) / 2
    minimum = float(np.linalg.eigvalsh(symmetric).min())
    ridge = max(0.0, 1e-10 - minimum)
    if ridge:
        symmetric = symmetric + np.eye(len(symmetric)) * ridge
    return symmetric, ridge


def _solve_slsqp(
    mu: np.ndarray,
    sigma: np.ndarray,
    rf: float,
    pretrade: np.ndarray,
    rates: np.ndarray,
    request: ScenarioRequest,
) -> tuple[np.ndarray, str]:
    classes = data.assets()["class"].to_numpy()
    n = len(mu)

    def objective(weights: np.ndarray) -> float:
        numerator = float(weights @ (mu - rf) - rates @ np.abs(weights - pretrade))
        denominator = float(np.sqrt(max(weights @ sigma @ weights, 1e-16)))
        return -numerator / denominator

    constraints: list[dict[str, Any]] = [{"type": "eq", "fun": lambda weights: weights.sum() - 1}]
    for class_name, cap in request.class_caps:
        mask = classes == class_name
        constraints.append(
            {
                "type": "ineq",
                "fun": lambda weights, mask=mask, cap=cap: cap - weights[mask].sum(),
            }
        )
    start = np.repeat(1 / n, n)
    result = minimize(
        objective,
        start,
        method="SLSQP",
        bounds=[(0, request.asset_cap)] * n,
        constraints=constraints,
        options={"ftol": 1e-11, "maxiter": 2000},
    )
    if not result.success:
        raise ValueError(f"Fallback optimizer failed: {result.message}")
    weights = np.clip(result.x, 0, None)
    return weights / weights.sum(), f"SLSQP: {result.message}"


def solve_max_sharpe(
    mu: np.ndarray,
    sigma: np.ndarray,
    rf: float,
    pretrade: np.ndarray,
    rates: np.ndarray,
    request: ScenarioRequest,
) -> tuple[np.ndarray, dict[str, Any]]:
    sigma, ridge = _positive_definite(sigma)
    n = len(mu)
    root = np.linalg.cholesky(sigma).T
    y = cp.Variable(n)
    scale = cp.Variable()
    absolute_trade = cp.Variable(n, nonneg=True)
    constraints = [
        cp.sum(y) == scale,
        y >= 0,
        y <= request.asset_cap * scale,
        scale >= 1e-8,
        absolute_trade >= y - scale * pretrade,
        absolute_trade >= -(y - scale * pretrade),
        (mu - rf) @ y - rates @ absolute_trade >= 1,
    ]
    classes = data.assets()["class"].to_numpy()
    for class_name, cap in request.class_caps:
        mask = np.flatnonzero(classes == class_name)
        if len(mask):
            constraints.append(cp.sum(y[mask]) <= cap * scale)
    problem = cp.Problem(cp.Minimize(cp.norm(root @ y, 2)), constraints)
    try:
        problem.solve(solver="CLARABEL", verbose=False)
    except cp.error.SolverError:
        problem.solve(solver="SCS", verbose=False, eps=1e-7)
    if problem.status not in {cp.OPTIMAL, cp.OPTIMAL_INACCURATE} or scale.value is None:
        weights, status = _solve_slsqp(mu, sigma, rf, pretrade, rates, request)
        return weights, {"solver": "SLSQP", "status": status, "ridge_added": ridge}
    weights = np.asarray(y.value, dtype=float).reshape(-1) / float(scale.value)
    weights[np.abs(weights) < 1e-10] = 0
    weights = np.clip(weights, 0, None)
    weights /= weights.sum()
    return weights, {"solver": "CLARABEL", "status": problem.status, "ridge_added": ridge}


def _drift(weights: np.ndarray, returns: pd.DataFrame) -> np.ndarray:
    if returns.empty:
        return weights
    growth = np.prod(1 + returns.to_numpy(), axis=0)
    values = weights * growth
    return values / values.sum() if values.sum() > 0 else weights


def _cost_rates(request: ScenarioRequest) -> np.ndarray:
    mapping = data.COST_BPS[request.cost_scenario]
    return data.assets()["class"].map(mapping).astype(float).to_numpy() / 10_000


def _max_drawdown(returns: np.ndarray) -> float:
    wealth = np.cumprod(1 + returns)
    peaks = np.maximum.accumulate(np.concatenate(([1.0], wealth)))[:-1]
    return float(np.min(wealth / peaks - 1))


def calculate_metrics(daily: pd.DataFrame, weights: pd.DataFrame) -> dict[str, float]:
    returns = daily["net_return"].to_numpy(dtype=float)
    risk_free = data.cdi().reindex(pd.DatetimeIndex(daily["date"])).to_numpy(dtype=float)
    if len(risk_free) != len(returns) or not np.isfinite(risk_free).all():
        raise ValueError("CDI could not be aligned with the scenario return dates")
    n = len(returns)
    cumulative = float(np.prod(1 + returns) - 1)
    annualized = float((1 + cumulative) ** (data.ANNUALIZATION / n) - 1)
    excess = returns - risk_free
    volatility = float(np.std(returns, ddof=1) * np.sqrt(data.ANNUALIZATION))
    sharpe = float(np.mean(excess) / np.std(excess, ddof=1) * np.sqrt(data.ANNUALIZATION))
    downside = float(np.sqrt(np.mean(np.minimum(excess, 0) ** 2)) * np.sqrt(data.ANNUALIZATION))
    sortino = float(np.mean(excess) * data.ANNUALIZATION / downside) if downside > 0 else np.nan
    drawdown = _max_drawdown(returns)
    q95, q99 = np.quantile(returns, [0.05, 0.01], method="linear")
    target_summary = weights.drop_duplicates(["rebalance_date"])[
        ["rebalance_date", "hhi", "effective_assets", "max_weight"]
    ]
    inflation = data.inflation_benchmarks()
    ipca = float(inflation["ipca_wealth"].iloc[-1] - 1)
    ipca_plus = float(inflation["ipca_plus_6_wealth"].iloc[-1] - 1)
    return {
        "cumulative_return_gross": float(np.prod(1 + daily["gross_return"]) - 1),
        "cumulative_return_net": cumulative,
        "annualized_return_net": annualized,
        "annualized_volatility": volatility,
        "sharpe_cdi": sharpe,
        "sortino_cdi": sortino,
        "max_drawdown": drawdown,
        "calmar": annualized / abs(drawdown) if drawdown < 0 else np.nan,
        "var_95": float(-q95),
        "es_95": float(-returns[returns <= q95].mean()),
        "var_99": float(-q99),
        "es_99": float(-returns[returns <= q99].mean()),
        "real_return_over_ipca": (1 + cumulative) / (1 + ipca) - 1,
        "excess_return_over_ipca_plus_6": (1 + cumulative) / (1 + ipca_plus) - 1,
        "annual_turnover": float(daily["turnover"].sum()),
        "total_cost_fraction": float(daily["transaction_cost"].sum()),
        "average_hhi": float(target_summary["hhi"].mean()),
        "minimum_effective_assets": float(target_summary["effective_assets"].min()),
        "maximum_weight": float(target_summary["max_weight"].max()),
        "observations": float(n),
    }


@lru_cache(maxsize=128)
def run_scenario(request: ScenarioRequest) -> ScenarioResult:
    feasible, capacity = validate_request(request)
    if not feasible:
        raise ValueError(f"Infeasible portfolio capacity: {capacity:.6f}")

    universe = data.assets()
    returns = data.simple_returns()
    selected_schedule = data.schedule().loc[data.schedule()["frequency"] == request.frequency]
    rates = _cost_rates(request)
    previous_target: np.ndarray | None = None
    previous_date: pd.Timestamp | None = None
    target_rows: list[pd.DataFrame] = []
    diagnostics: list[dict[str, Any]] = []

    for row in selected_schedule.itertuples(index=False):
        date = pd.Timestamp(row.rebalance_date)
        pretrade = np.zeros(len(universe))
        if previous_target is not None and previous_date is not None:
            interval = returns[(returns.index >= previous_date) & (returns.index < date)]
            pretrade = _drift(previous_target, interval)
        horizon_fraction = float(row.horizon) / data.ANNUALIZATION
        mu = (
            data.expected_returns(
                request.frequency, date.strftime("%Y-%m-%d"), request.covariance_model, request.mean_id
            )
            * horizon_fraction
        )
        sigma = (
            data.covariance(request.frequency, date.strftime("%Y-%m-%d"), request.covariance_model) * horizon_fraction
        )
        rf = float(data.cdi_annual().loc[date]) * horizon_fraction
        target, diagnostic = solve_max_sharpe(mu, sigma, rf, pretrade, rates, request)
        expected_cost = float(rates @ np.abs(target - pretrade))
        expected_risk = float(np.sqrt(target @ sigma @ target))
        expected_excess = float(target @ (mu - rf) - expected_cost)
        frame = universe[["asset", "original_ticker", "class"]].copy()
        frame["rebalance_date"] = date
        frame["application_end"] = pd.Timestamp(row.application_end)
        frame["pretrade_weight"] = pretrade
        frame["target_weight"] = target
        frame["trade"] = target - pretrade
        frame["turnover"] = 0.5 * np.abs(target - pretrade).sum()
        frame["expected_cost"] = expected_cost
        frame["predicted_period_volatility"] = expected_risk
        frame["expected_net_sharpe"] = expected_excess / expected_risk
        frame["hhi"] = float(target @ target)
        frame["effective_assets"] = 1 / float(target @ target)
        frame["max_weight"] = float(target.max())
        target_rows.append(frame)
        diagnostics.append({"rebalance_date": date.strftime("%Y-%m-%d"), **diagnostic})
        previous_target = target
        previous_date = date

    weights = pd.concat(target_rows, ignore_index=True)
    targets = {
        pd.Timestamp(date): group.set_index("asset")["target_weight"].reindex(universe["asset"]).to_numpy()
        for date, group in weights.groupby("rebalance_date")
    }
    current = np.zeros(len(universe))
    wealth = 1.0
    daily_rows: list[dict[str, Any]] = []
    trade_rows: list[pd.DataFrame] = []
    for date, returns_row in returns.iterrows():
        cost_fraction = 0.0
        turnover = 0.0
        if date in targets:
            target = targets[date]
            trade = target - current
            per_asset_cost = np.abs(trade) * rates
            turnover = float(0.5 * np.abs(trade).sum())
            cost_fraction = float(per_asset_cost.sum())
            trade_frame = universe[["asset", "class"]].copy()
            trade_frame["date"] = date
            trade_frame["pretrade_weight"] = current
            trade_frame["target_weight"] = target
            trade_frame["trade"] = trade
            trade_frame["turnover"] = turnover
            trade_frame["cost_bps"] = rates * 10_000
            trade_frame["cost_fraction"] = per_asset_cost
            trade_rows.append(trade_frame)
            current = target.copy()
        gross_return = float(current @ returns_row.to_numpy())
        net_return = float((1 - cost_fraction) * (1 + gross_return) - 1)
        wealth *= 1 + net_return
        daily_rows.append(
            {
                "date": date,
                "gross_return": gross_return,
                "net_return": net_return,
                "transaction_cost": cost_fraction,
                "turnover": turnover,
                "wealth": wealth,
            }
        )
        if 1 + gross_return > 0:
            current = current * (1 + returns_row.to_numpy()) / (1 + gross_return)

    daily = pd.DataFrame(daily_rows)
    trades = pd.concat(trade_rows, ignore_index=True)
    metrics = calculate_metrics(daily, weights)

    risk_rows: list[dict[str, Any]] = []
    for date, group in weights.groupby("rebalance_date"):
        first = group.iloc[0]
        end = pd.Timestamp(first["application_end"])
        interval = daily[(daily["date"] >= date) & (daily["date"] <= end)]
        realized = float(interval["net_return"].std(ddof=1) * np.sqrt(data.ANNUALIZATION))
        predicted = float(first["predicted_period_volatility"] / np.sqrt(len(interval) / data.ANNUALIZATION))
        risk_rows.append(
            {
                "rebalance_date": date,
                "application_end": end,
                "predicted_annualized_volatility": predicted,
                "realized_annualized_volatility": realized,
                "forecast_error": realized - predicted,
            }
        )
    risk = pd.DataFrame(risk_rows)

    class_by_date = weights.groupby(["rebalance_date", "class"])["target_weight"].sum()
    binding = [
        class_name
        for class_name, cap in request.class_caps
        if class_name in class_by_date.index.get_level_values("class")
        and bool(np.isclose(class_by_date.xs(class_name, level="class"), cap, atol=1e-4).any())
    ]
    sums = weights.groupby("rebalance_date")["target_weight"].sum()
    class_totals = weights.groupby(["rebalance_date", "class"])["target_weight"].sum()
    validation = {
        "weights_sum_to_one": bool(np.allclose(sums.to_numpy(), 1, atol=1e-7)),
        "weights_nonnegative": bool((weights["target_weight"] >= -1e-9).all()),
        "asset_caps_respected": bool((weights["target_weight"] <= request.asset_cap + 1e-7).all()),
        "class_caps_respected": all(
            float(class_totals.xs(class_name, level="class").max()) <= cap + 1e-7
            for class_name, cap in request.class_caps
            if class_name in class_totals.index.get_level_values("class")
        ),
        "finite_returns": bool(np.isfinite(daily["net_return"]).all()),
        "wealth_reconciled": bool(np.isclose(daily["wealth"].iloc[-1], np.prod(1 + daily["net_return"]), atol=1e-10)),
    }
    return ScenarioResult(
        scenario_id=request.scenario_id,
        request=request,
        weights=weights,
        trades=trades,
        daily=daily,
        metrics=metrics,
        risk=risk,
        binding_constraints=binding,
        diagnostics=diagnostics,
        validation=validation,
    )


@lru_cache(maxsize=128)
def run_scenario_family(request: ScenarioRequest) -> ScenarioFamilyResult:
    """Solve every primary covariance method under one shared, atomic configuration."""
    family_payload = asdict(request)
    family_payload.pop("covariance_model")
    family_id = hashlib.sha256(json.dumps(family_payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[
        :12
    ]
    results = {model: run_scenario(replace(request, covariance_model=model)) for model in data.PRIMARY_MODELS}
    return ScenarioFamilyResult(
        family_id=family_id,
        selected_model=request.covariance_model,
        results=results,
    )
