from __future__ import annotations

import numpy as np
import pandas as pd
import plotly.graph_objects as go

from . import data
from .i18n import tr

INK = "#172033"
MUTED = "#697386"
TEAL = "#0f6f78"
NAVY = "#173f5f"
ORANGE = "#c96a2b"
GRID = "#e7e9ed"
SERIES = [TEAL, NAVY, "#658c9c", ORANGE, "#7a6f9b", "#8a8f98"]
MODEL_COLORS = {
    "Markowitz": INK,
    "DCC-GARCH": "#0072B2",
    "aDCC-GJR-GARCH": "#009E73",
    "aDCC-EGARCH": "#D55E00",
}
CLASS_COLORS = {
    "Acao": "#173F5F",
    "ETF bolsa": "#0F6F78",
    "FII": "#658C9C",
    "ETF renda fixa": "#7A6F9B",
    "Cambio": "#C96A2B",
    "Cripto": "#8A8F98",
}


def base_layout(figure: go.Figure, language: str, title_key: str, height: int = 430) -> go.Figure:
    figure.update_layout(
        title={"text": tr(language, title_key), "x": 0, "xanchor": "left", "font": {"size": 18}},
        height=height,
        margin={"l": 55, "r": 20, "t": 60, "b": 45},
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font={"family": "Inter, IBM Plex Sans, Arial, sans-serif", "color": INK, "size": 12},
        hoverlabel={"bgcolor": "white", "font": {"color": INK}},
        legend={"orientation": "h", "y": -0.17, "x": 0, "title": None},
    )
    figure.update_xaxes(showgrid=False, zeroline=False, linecolor=GRID)
    figure.update_yaxes(gridcolor=GRID, zeroline=False)
    return figure


def _cumulative_trace(frame: pd.DataFrame) -> tuple[pd.DatetimeIndex, np.ndarray]:
    dates = pd.DatetimeIndex(pd.to_datetime(frame["date"]))
    baseline_date = dates.min() - pd.Timedelta(days=1)
    cumulative = frame["wealth"].astype(float).to_numpy() - 1
    return dates.insert(0, baseline_date), np.concatenate(([0.0], cumulative))


def wealth_figure(family_daily: dict[str, pd.DataFrame], language: str) -> go.Figure:
    figure = go.Figure()
    for model in data.PRIMARY_MODELS:
        dates, cumulative = _cumulative_trace(family_daily[model])
        figure.add_trace(
            go.Scatter(
                x=dates,
                y=cumulative,
                mode="lines",
                name=model,
                line={
                    "color": MODEL_COLORS[model],
                    "width": 2,
                    "dash": "solid",
                },
                hovertemplate=f"{model}<br>%{{x|%d/%m/%Y}}<br>%{{y:.2%}}<extra></extra>",
            )
        )
    benchmarks = data.benchmark_daily()
    benchmark_styles = {
        "CDI": ("CDI", "#7A7A7A", "dash"),
        "IPCA_mais_6": ("IPCA+6%", "#8E6A8A", "dot"),
    }
    for strategy_id, (label, color, dash) in benchmark_styles.items():
        selected = benchmarks[benchmarks["strategy_id"] == strategy_id]
        dates, cumulative = _cumulative_trace(selected)
        figure.add_trace(
            go.Scatter(
                x=dates,
                y=cumulative,
                mode="lines",
                name=label,
                line={"color": color, "width": 1.5, "dash": dash},
                hovertemplate=f"{label}<br>%{{x|%d/%m/%Y}}<br>%{{y:.2%}}<extra></extra>",
            )
        )
    base_layout(figure, language, "overview.wealth_title", 470)
    figure.add_hline(y=0, line={"color": GRID, "width": 1})
    figure.update_layout(legend={"orientation": "h", "y": -0.2, "x": 0, "title": None})
    figure.update_yaxes(title=tr(language, "overview.wealth_y"), tickformat=".0%")
    figure.update_xaxes(hoverformat="%d/%m/%Y" if language == "pt-BR" else "%b %d, %Y")
    return figure


def performance_scatter(family_metrics: dict[str, dict[str, float]], language: str) -> go.Figure:
    figure = go.Figure()
    for model in data.PRIMARY_MODELS:
        metrics = family_metrics[model]
        figure.add_trace(
            go.Scatter(
                x=[metrics["annualized_volatility"]],
                y=[metrics["annualized_return_net"]],
                mode="markers+text",
                text=[model],
                textposition="top center",
                name=model,
                marker={"size": 12, "color": MODEL_COLORS[model]},
                hovertemplate=(
                    f"{model}<br>{tr(language, 'metrics.volatility')}: %{{x:.2%}}"
                    f"<br>{tr(language, 'metrics.net_return')}: %{{y:.2%}}<extra></extra>"
                ),
            )
        )
    base_layout(figure, language, "performance.scatter_title", 450)
    figure.update_layout(showlegend=False)
    figure.update_xaxes(title=tr(language, "metrics.volatility"), tickformat=".0%")
    figure.update_yaxes(title=tr(language, "metrics.net_return"), tickformat=".0%")
    return figure


def class_allocation_figure(custom: pd.DataFrame, model: str, language: str) -> go.Figure:
    custom_date = custom["rebalance_date"].max()
    custom_class = custom[custom["rebalance_date"] == custom_date].groupby("class")["target_weight"].sum()
    names = list(data.CLASS_ORDER)
    labels = [tr(language, f"class.{name}") for name in names]
    figure = go.Figure(
        go.Pie(
            labels=labels,
            values=[custom_class.get(name, 0) for name in names],
            hole=0.58,
            sort=False,
            marker={"colors": [CLASS_COLORS[name] for name in names], "line": {"color": "#fbfbfa", "width": 1}},
            textinfo="percent",
            textposition="inside",
            hovertemplate=f"{model}<br>%{{label}}: %{{value:.2%}}<extra></extra>",
        )
    )
    figure.update_layout(
        title={"text": model, "x": 0.5, "xanchor": "center", "font": {"size": 15}},
        height=340,
        margin={"l": 10, "r": 10, "t": 48, "b": 10},
        paper_bgcolor="rgba(0,0,0,0)",
        font={"family": "Inter, IBM Plex Sans, Arial, sans-serif", "color": INK, "size": 11},
        showlegend=False,
    )
    return figure


def risk_figure(risk: pd.DataFrame, model: str, language: str) -> go.Figure:
    labels = pd.to_datetime(risk["rebalance_date"]).dt.strftime("%m/%Y" if language == "pt-BR" else "%b %Y")
    figure = go.Figure()
    figure.add_trace(
        go.Bar(
            x=labels, y=risk["predicted_annualized_volatility"], name=tr(language, "risk.predicted"), marker_color=NAVY
        )
    )
    figure.add_trace(
        go.Bar(
            x=labels, y=risk["realized_annualized_volatility"], name=tr(language, "risk.realized"), marker_color=TEAL
        )
    )
    base_layout(figure, language, "risk.predicted_vs_realized", 350)
    figure.update_layout(
        barmode="group",
        title={"text": model, "x": 0.5, "xanchor": "center", "font": {"size": 15}},
        showlegend=False,
    )
    figure.update_yaxes(tickformat=".0%")
    return figure


def bitcoin_price_figure(language: str) -> go.Figure:
    frame = data.bitcoin_components()
    series = {
        "BTC-USD": frame["btc_usd"] / frame["btc_usd"].iloc[0],
        "PTAX": frame["ptax_brl_usd"] / frame["ptax_brl_usd"].iloc[0],
        "BTC-BRL": frame["btc_brl"] / frame["btc_brl"].iloc[0],
    }
    figure = go.Figure()
    for index, (name, values) in enumerate(series.items()):
        figure.add_trace(go.Scatter(x=frame["date"], y=values, mode="lines", name=name, line={"color": SERIES[index]}))
    base_layout(figure, language, "bitcoin.price_title", 440)
    figure.update_yaxes(tickformat=".2f")
    return figure


def bitcoin_decomposition_figure(language: str) -> go.Figure:
    frame = data.bitcoin_components().dropna(subset=["log_return_btc_brl"])
    names = {
        "log_return_btc_usd": "BTC-USD",
        "log_return_fx": "PTAX",
        "log_return_btc_brl": "BTC-BRL",
    }
    figure = go.Figure()
    for index, (column, name) in enumerate(names.items()):
        figure.add_trace(
            go.Scatter(
                x=frame["date"], y=frame[column].cumsum(), mode="lines", name=name, line={"color": SERIES[index]}
            )
        )
    base_layout(figure, language, "bitcoin.decomposition_title", 390)
    figure.update_yaxes(tickformat=".0%")
    return figure
