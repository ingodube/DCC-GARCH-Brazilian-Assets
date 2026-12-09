"""Read-only derived analytics. No refits, optimization or alteration of saved results."""

import math

from portfolio_lab import data

KPI = [
    ("metrics.net_return", "cumulative_return_net", 1),
    ("metrics.volatility", "annualized_volatility", -1),
    ("metrics.drawdown", "max_drawdown", 1),
    ("metrics.sharpe", "sharpe_cdi", 1),
    ("metrics.var95", "var_95", -1),
]
DEFAULT_ASSETS = ["Vale", "Ibovespa", "BTG Logistica", "IMAB11", "Dolar", "Bitcoin"]


def leaders(family, key, direction):
    scale = 100 if key == "sharpe_cdi" else 10000
    values = {
        m: math.floor(r["metrics"][key] * scale + 0.5) * direction
        for m, r in family["results"].items()
        if math.isfinite(r["metrics"][key])
    }
    return [m for m, v in values.items() if v == max(values.values())]


def holdings(family, model):
    universe = data.assets().to_dict("records")
    current = [0.0] * len(universe)
    targets = family["results"][model]["weights"]
    output = []
    for date, returns in data.simple_returns().iterrows():
        date = date.strftime("%Y-%m-%d")
        rebalance = {r["asset"]: r["target_weight"] for r in targets if str(r["rebalance_date"])[:10] == date}
        if rebalance:
            current = [rebalance[a["asset"]] for a in universe]
        gross = sum(w * r for w, r in zip(current, returns, strict=True))
        output.append(
            dict(
                date=date,
                weights=current.copy(),
                classes=[
                    sum(w for w, a in zip(current, universe, strict=True) if a["class"] == c) for c in data.CLASS_ORDER
                ],
                gross_return=gross,
            )
        )
        current = [w * (1 + r) / (1 + gross) for w, r in zip(current, returns, strict=True)]
    return output


def simulate(family, model, start, capital):
    dates = data.simple_returns().index.strftime("%Y-%m-%d")
    if start not in dates or not math.isfinite(capital) or capital <= 0:
        raise ValueError("Invalid simulation inputs")
    strategy = family["results"][model]
    rates = data.COST_BPS[strategy["request"]["cost_scenario"]]
    universe = data.assets().to_dict("records")
    historical = {str(r["date"])[:10]: r for r in strategy["daily"]}
    wealth = peak = float(capital)
    drawdown = amount = 0.0
    daily = []
    for i, row in enumerate(r for r in holdings(family, model) if r["date"] >= start):
        cost = (
            sum(w * rates[a["class"]] / 10000 for w, a in zip(row["weights"], universe, strict=True))
            if i == 0
            else historical[row["date"]]["transaction_cost"]
        )
        net = (1 - cost) * (1 + row["gross_return"]) - 1
        wealth *= 1 + net
        peak = max(peak, wealth)
        drawdown = min(drawdown, wealth / peak - 1)
        amount = max(amount, peak - wealth)
        daily.append(dict(date=row["date"], wealth=wealth, net_return=net, transaction_cost=cost))
    return dict(
        model=model,
        capital=capital,
        start=start,
        final_value=wealth,
        net_gain=wealth - capital,
        max_drawdown=drawdown,
        max_drawdown_amount=amount,
        daily=daily,
    )


def correlations(frequency, date, model, assets):
    import numpy as np

    covariance = data.covariance(frequency, date, model)
    correlation = covariance / np.sqrt(np.outer(np.diag(covariance), np.diag(covariance)))
    universe = data.assets()["asset"].tolist()
    indices = [universe.index(a) for a in assets]
    return np.clip(correlation[np.ix_(indices, indices)], -1, 1).tolist()
