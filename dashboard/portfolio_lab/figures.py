from __future__ import annotations

import numpy as np
import pandas as pd
import plotly.graph_objects as go

from . import data
from .i18n import tr

INK = "#172033"
MUTED = "#697386"
TEAL = "#008f82"
NAVY = "#143552"
ORANGE = "#c96a2b"
GRID = "#e7e9ed"
TOP_LEGEND = dict(orientation="h", xanchor="right", x=1, y=1.035, yanchor="bottom", font=dict(size=12))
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


def _numeric_bounds(
    values: np.ndarray | list[float], padding: float = 0.06, include_zero: bool = False, minimum_span: float = 1e-6
) -> tuple[float, float]:
    finite = np.asarray(values, dtype=float)
    finite = finite[np.isfinite(finite)]
    minimum = float(finite.min()) if finite.size else 0.0
    maximum = float(finite.max()) if finite.size else 1.0
    if include_zero:
        minimum = min(minimum, 0.0)
        maximum = max(maximum, 0.0)
    raw_span = maximum - minimum
    span = max(raw_span, minimum_span)
    if raw_span < minimum_span:
        midpoint = (minimum + maximum) / 2
        minimum, maximum = midpoint - span / 2, midpoint + span / 2
    return minimum - span * padding, maximum + span * padding


def _touch_zoom_layout(
    figure: go.Figure,
    x_values,
    y_values,
    *,
    x_kind: str,
    x_padding: float = 0.015,
    y_padding: float = 0.06,
    y_include_zero: bool = False,
    x_minimum_span: float = 1e-6,
    y_minimum_span: float = 1e-6,
) -> go.Figure:
    if x_kind == "date":
        timestamps = pd.to_datetime(pd.Series(x_values), errors="coerce").dropna()
        milliseconds = np.asarray([timestamp.value / 1_000_000 for timestamp in timestamps], dtype=float)
        x_minimum_span = max(x_minimum_span, 24 * 60 * 60 * 1000)
        x_bounds = _numeric_bounds(milliseconds, x_padding, minimum_span=x_minimum_span)
        x_range = [pd.to_datetime(value, unit="ms").isoformat() for value in x_bounds]
    elif x_kind == "category":
        count = len(list(x_values))
        x_bounds = (-0.5, max(count - 0.5, 0.5))
        x_range = list(x_bounds)
        x_minimum_span = 1
    else:
        x_bounds = _numeric_bounds(x_values, x_padding, minimum_span=x_minimum_span)
        x_range = list(x_bounds)
    y_bounds = _numeric_bounds(y_values, y_padding, y_include_zero, y_minimum_span)
    axis_type = "date" if x_kind == "date" else "category" if x_kind == "category" else "linear"
    figure.update_xaxes(range=x_range, autorange=False, type=axis_type)
    figure.update_yaxes(range=list(y_bounds), autorange=False)
    figure.update_layout(
        meta={
            "touch_zoom": {
                "x": {"min": x_bounds[0], "max": x_bounds[1]},
                "y": {"min": y_bounds[0], "max": y_bounds[1]},
                "xMinSpan": max(x_minimum_span, (x_bounds[1] - x_bounds[0]) / 100),
                "yMinSpan": max(y_minimum_span, (y_bounds[1] - y_bounds[0]) / 100),
                "xKind": x_kind,
            }
        }
    )
    return figure


def base_layout(figure: go.Figure, language: str, title_key: str, height: int = 430) -> go.Figure:
    figure.update_layout(separators=",." if language == "pt-BR" else ".,",
        title={"text": tr(language, title_key), "x": 0, "xanchor": "left", "font": {"size": 18}},
        height=height,
        margin={"l": 55, "r": 20, "t": 60, "b": 45},
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font={"family": "Inter, IBM Plex Sans, Arial, sans-serif", "color": INK, "size": 12},
        hoverlabel={"bgcolor": "white", "bordercolor": "#93acbe", "font": {"color": INK, "size": 12}},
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
            )
        )
    base_layout(figure, language, "overview.wealth_title", 360)
    figure.add_hline(y=0, line={"color": GRID, "width": 1})
    figure.update_layout(separators=",." if language == "pt-BR" else ".,",
        hovermode="x unified",
        hoverdistance=-1,
        legend=TOP_LEGEND,
        margin=dict(l=39, r=20, t=48, b=42),
    )
    figure.update_yaxes(
        title=tr(language, "overview.wealth_y"), title_standoff=2, automargin=False,
        tickformat=".0%", hoverformat=".2%"
    )
    figure.update_xaxes(
        hoverformat="%d/%m/%Y" if language == "pt-BR" else "%b %d, %Y",
        automargin=False,
        tickformatstops=[
            {"dtickrange": [86400000, "M1"], "value": "%d/%m"},
            {"dtickrange": ["M1", None], "value": "%m/%Y"},
        ] if language == "pt-BR" else [],
        showspikes=True,
        spikemode="across",
        spikesnap="hovered data",
        spikecolor=MUTED,
        spikedash="dot",
        spikethickness=1,
    )
    x_values = [value for trace in figure.data for value in trace.x]
    y_values = [value for trace in figure.data for value in trace.y]
    _touch_zoom_layout(figure, x_values, y_values, x_kind="date", y_include_zero=True)
    return figure


def performance_scatter(family_metrics: dict[str, dict[str, float]], language: str) -> go.Figure:
    figure = go.Figure()
    symbols = ["circle", "square", "diamond", "triangle-up"]
    for model, symbol in zip(data.PRIMARY_MODELS, symbols, strict=True):
        metrics = family_metrics[model]
        figure.add_trace(
            go.Scatter(
                x=[metrics["annualized_volatility"]],
                y=[metrics["annualized_return_net"]],
                mode="markers",
                name=model,
                marker={"size": 12, "symbol": symbol, "color": MODEL_COLORS[model]},
                hovertemplate=(
                    f"{model}<br>{tr(language, 'metrics.volatility')}: %{{x:.2%}}"
                    f"<br>{tr(language, 'metrics.net_return')}: %{{y:.2%}}<extra></extra>"
                ),
            )
        )
    base_layout(figure, language, "performance.scatter_title", 380)
    figure.update_layout(showlegend=True, legend=TOP_LEGEND, margin=dict(l=70, r=20, t=48, b=62))
    figure.update_xaxes(title=tr(language, "metrics.volatility"), tickformat=".1%", automargin=True)
    figure.update_yaxes(title=tr(language, "metrics.net_return"), tickformat=".1%", automargin=True)
    x_values = [metrics["annualized_volatility"] for metrics in family_metrics.values()]
    y_values = [metrics["annualized_return_net"] for metrics in family_metrics.values()]
    _touch_zoom_layout(
        figure,
        x_values,
        y_values,
        x_kind="number",
        x_padding=0.18,
        y_padding=0.18,
        x_minimum_span=0.01,
        y_minimum_span=0.01,
    )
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
    figure.update_layout(separators=",." if language == "pt-BR" else ".,",
        title={"text": model, "x": 0.5, "xanchor": "center", "font": {"size": 15}},
        height=300,
        margin={"l": 10, "r": 10, "t": 48, "b": 10},
        paper_bgcolor="rgba(0,0,0,0)",
        font={"family": "Inter, IBM Plex Sans, Arial, sans-serif", "color": INK, "size": 11},
        showlegend=False,
    )
    return figure


def risk_figure(risk: pd.DataFrame, model: str, language: str, y_max: float | None = None) -> go.Figure:
    dates = pd.to_datetime(risk["rebalance_date"])
    labels = dates.dt.strftime("%m/%Y" if language == "pt-BR" else "%b %Y")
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
    base_layout(figure, language, "risk.predicted_vs_realized", 316)
    figure.update_layout(separators=",." if language == "pt-BR" else ".,",
        barmode="group",
        margin=dict(l=42, r=14, t=48, b=72 if len(labels) > 4 else 40),
        title={"text": model, "x": 0.5, "xanchor": "center", "font": {"size": 15}},
        showlegend=False,
    )
    figure.update_xaxes(automargin=True, tickangle=-90 if len(labels) > 4 else 0)
    figure.update_yaxes(tickformat=".0%")
    y_values = np.concatenate(
        [risk["predicted_annualized_volatility"].to_numpy(), risk["realized_annualized_volatility"].to_numpy()]
    )
    _touch_zoom_layout(figure, labels, y_values, x_kind="category", y_padding=0.1, y_include_zero=True)
    if y_max is not None:
        figure.update_yaxes(range=[0, y_max])
        figure.layout.meta["touch_zoom"]["y"] = {"min": 0, "max": y_max}
        figure.layout.meta["touch_zoom"]["yMinSpan"] = y_max / 100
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
