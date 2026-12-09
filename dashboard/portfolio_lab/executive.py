"""Executive presentation and read-only exploration for the Dash reference UI."""

import json
from datetime import date
from pathlib import Path
from uuid import uuid4

import plotly.graph_objects as go
from dash import dcc, html

from portfolio_lab import data, insights
from portfolio_lab.figures import CLASS_COLORS
from portfolio_lab.i18n import format_currency, format_number, format_percent, tr


def info(language, term):
    tooltip_id = f"glossary-{term}-{uuid4().hex}"
    return html.Span(
        [
            html.Button(
                "?",
                className="info-icon",
                type="button",
                **{"aria-label": tr(language, "accessibility.more_info"), "aria-describedby": tooltip_id},
            ),
            html.Span(tr(language, f"glossary.{term}"), id=tooltip_id, className="info-tooltip", role="tooltip"),
        ],
        className="info-wrap",
    )


def summary_lines(family, language):
    metrics = [r["metrics"] for r in family["results"].values()]

    def lead(key, direction):
        return ", ".join(insights.leaders(family, key, direction))

    def percent(value):
        return format_percent(value, language)

    return [
        tr(
            language,
            "executive.return",
            models=lead("cumulative_return_net", 1),
            value=percent(max(r["cumulative_return_net"] for r in metrics)),
            low=percent(min(r["cumulative_return_net"] for r in metrics)),
            high=percent(max(r["cumulative_return_net"] for r in metrics)),
        ),
        tr(
            language,
            "executive.risk",
            vol_models=lead("annualized_volatility", -1),
            vol=percent(min(r["annualized_volatility"] for r in metrics)),
            dd_models=lead("max_drawdown", 1),
            dd=percent(max(r["max_drawdown"] for r in metrics)),
        ),
        tr(
            language,
            "executive.sharpe",
            models=lead("sharpe_cdi", 1),
            value=format_number(max(r["sharpe_cdi"] for r in metrics), language),
        ),
    ]


def top(family, language):
    terms = ["return", "volatility", "drawdown", "Sharpe", "VaR"]
    rows = []
    for model in data.PRIMARY_MODELS:
        metrics = family["results"][model]["metrics"]
        rows.append(
            html.Tr(
                [
                    html.Th(model, scope="row"),
                    *[
                        html.Td(
                            (format_number if key == "sharpe_cdi" else format_percent)(metrics[key], language),
                            className="metric-best" if model in insights.leaders(family, key, direction) else "",
                            **{
                                "aria-label": (format_number if key == "sharpe_cdi" else format_percent)(
                                    metrics[key], language
                                )
                                + " · "
                                + tr(language, "kpi.best")
                            }
                            if model in insights.leaders(family, key, direction)
                            else {},
                        )
                        for _, key, direction in insights.KPI
                    ],
                ]
            )
        )
    return [
        html.Div(
            html.Table(
                [
                    html.Thead(
                        html.Tr(
                            [
                                html.Th(tr(language, "table.method")),
                                *[
                                    html.Th([tr(language, label), info(language, terms[i])])
                                    for i, (label, _, _) in enumerate(insights.KPI)
                                ],
                            ]
                        )
                    ),
                    html.Tbody(rows),
                ]
            ),
            className="table-wrap kpi-matrix",
            tabIndex=0,
        ),
        html.P(tr(language, "kpi.note"), className="method-note"),
    ]


def story(language):
    return html.Div(
        [
            html.Section([html.H2(tr(language, f"story.{key}.title")), html.P(tr(language, f"story.{key}"))])
            for key in ["problem", "method", "results", "practice"]
        ],
        className="story",
    )


def methods(language):
    return [
        *math_content(language),
        html.H2(tr(language, "credit.title")),
        html.P(tr(language, "credit.body")),
        html.A(
            "Basel · Pillar 2 ↗",
            href="https://www.bis.org/committees/bcbs/basel-framework/standard/srp/20/inforce/2019-12-15/published/2019-12-15",
        ),
        html.H2(tr(language, "methodology.stack")),
        html.P(
            "R · rugarch · rmgarch → Parquet → Python · CVXPY · Clarabel → React · TypeScript · Plotly · SCS WebAssembly"
        ),
        html.P(html.A(tr(language, "methodology.repo"), href="https://github.com/ingodube/DCC-GARCH-Brazilian-Assets")),
        html.P(
            html.A(
                tr(language, "methodology.notebook"),
                href="https://github.com/ingodube/DCC-GARCH-Brazilian-Assets/blob/main/notebooks/portfolio_insights.ipynb",
            )
        ),
        html.P(tr(language, "methodology.version", version=date.today().isoformat()), className="method-note"),
    ]


def simulation(family, language, view):
    rows = [insights.simulate(family, m, view["start"], view["amount"]) for m in data.PRIMARY_MODELS]
    return html.Section(
        [
            html.H2(tr(language, "simulation.values")),
            html.Div(
                html.Table(
                    [
                        html.Thead(
                            html.Tr(
                                [
                                    html.Th(tr(language, k))
                                    for k in [
                                        "table.method",
                                        "simulation.final",
                                        "simulation.gain",
                                        "metrics.drawdown",
                                        "simulation.drop_money",
                                    ]
                                ]
                            )
                        ),
                        html.Tbody(
                            [
                                html.Tr(
                                    [
                                        html.Td(r["model"]),
                                        html.Td(format_currency(r["final_value"], language)),
                                        html.Td(format_currency(r["net_gain"], language)),
                                        html.Td(format_percent(r["max_drawdown"], language)),
                                        html.Td(format_currency(r["max_drawdown_amount"], language)),
                                    ]
                                )
                                for r in rows
                            ]
                        ),
                    ]
                ),
                className="table-wrap",
            ),
            html.P(tr(language, "simulation.note"), className="method-note"),
        ],
        className="simulation",
    )


def correlation(family, language, view):
    frequency = family["results"]["DCC-GARCH"]["request"]["frequency"]
    schedule = data.schedule().query("frequency == @frequency").sort_values("rebalance_date")
    dates = schedule["rebalance_date"].dt.strftime("%Y-%m-%d").tolist()
    step = min(view["step"], len(dates) - 1)
    universe = data.assets()
    selected = universe[universe["asset"].isin(view["assets"])]
    z = insights.correlations(frequency, dates[step], view["model"], selected["asset"].tolist())
    figure = go.Figure(
        go.Heatmap(
            z=z,
            x=["BTC-BRL*" if r["class"] == "Cripto" else r["original_ticker"] for r in selected.to_dict("records")],
            y=["BTC-BRL*" if r["class"] == "Cripto" else r["original_ticker"] for r in selected.to_dict("records")],
            zmin=-1,
            zmax=1,
            colorscale=[[0, "#8c510a"], [0.5, "#f5f5f5"], [1, "#01665e"]],
            hovertemplate="%{y} / %{x}: %{z:.2f}<extra></extra>",
        )
    )
    figure.update_layout(
        separators=",." if language=="pt-BR" else ".,",
        height=500,
        title=f"{view['model']} · {dates[step]}",
        margin=dict(l=95, r=30, t=45, b=95),
        xaxis=dict(tickangle=-45, automargin=True),
        yaxis=dict(autorange="reversed", automargin=True),
        paper_bgcolor="rgba(0,0,0,0)",
        dragmode=False,
    )
    return html.Section(
        [
            html.H2(tr(language, "correlation.title")),
            html.P(tr(language, "correlation.note")),
            *(
                [html.P(tr(language, "correlation.bitcoin_note"), className="method-note")]
                if "Bitcoin" in view["assets"]
                else []
            ),
            html.Div(
                [
                    html.Label(
                        [
                            tr(language, "correlation.method"),
                            dcc.Dropdown(
                                id="correlation-model",
                                options=list(data.PRIMARY_MODELS),
                                value=view["model"],
                                clearable=False,
                            ),
                        ]
                    ),
                    html.Label(
                        [
                            tr(language, "correlation.date"),
                            html.Output(
                                dates[step] if language == "en" else "/".join(reversed(dates[step].split("-"))),
                                **{"data-date": dates[step]},
                            ),
                            dcc.Slider(
                                id="correlation-step",
                                min=0,
                                max=max(1, len(dates) - 1),
                                step=1,
                                value=step,
                                disabled=len(dates) == 1,
                                marks=None,
                            ),
                        ]
                    ),
                ],
                className="inline-controls",
            ),
            html.Details(
                [
                    html.Summary(tr(language, "correlation.assets")),
                    dcc.Checklist(
                        id="correlation-assets",
                        options=[
                            {
                                "label": r.original_ticker,
                                "value": r.asset,
                                "disabled": (r.asset in view["assets"] and len(view["assets"]) <= 2)
                                or (r.asset not in view["assets"] and len(view["assets"]) >= 12),
                            }
                            for r in universe.itertuples()
                        ],
                        value=view["assets"],
                        className="asset-picker",
                    ),
                ]
            ),
            *([html.P(tr(language, "correlation.single"), className="method-note")] if len(dates) == 1 else []),
            html.Div(
                dcc.Graph(figure=figure, config={"displayModeBar": False, "responsive": True}), className="figure-block"
            ),
        ]
    )


def evolution(family, language):
    figures = []
    for model in data.PRIMARY_MODELS:
        rows = insights.holdings(family, model)
        figure = go.Figure(
            [
                go.Scatter(
                    x=[r["date"] for r in rows],
                    y=[r["classes"][i] for r in rows],
                    name=tr(language, f"class.{c}"),
                    mode="lines",
                    stackgroup="one",
                    line=dict(width=0.5, color=CLASS_COLORS[c]),
                    hovertemplate="%{y:.2%}<extra>%{fullData.name}</extra>",
                )
                for i, c in enumerate(data.CLASS_ORDER)
            ]
        )
        figure.update_layout(
            height=320,
            title=dict(text=model, font=dict(size=15)),
            margin=dict(l=45, r=15, t=40, b=45),
            showlegend=False,
            yaxis=dict(tickformat=".0%", range=[0, 1]),
            separators=",." if language=="pt-BR" else ".,",
            paper_bgcolor="rgba(0,0,0,0)",
            dragmode=False,
        )
        figures.append(
            html.Div(
                dcc.Graph(figure=figure, config={"displayModeBar": False, "responsive": True}), className="figure-block"
            )
        )
    return [html.P(tr(language, "allocation.evolution_note")), html.Div(figures, className="method-visual-grid")]


def math_content(language):
    equations=json.loads((Path(__file__).resolve().parents[1]/"math-equations.json").read_text(encoding="utf-8"))
    def formula(key):
        return html.Div(className="math-formula", **{"data-portfolio-formula":equations[key]})
    def prose(key):
        import re
        return html.P([html.Span(className="math-inline",**{"data-portfolio-formula":part[1:-1]}) if part.startswith("$") else part for part in re.split(r"(\$[^$]+\$)",tr(language,key))])
    sections=[]
    for model,key in [("Markowitz","markowitz"),("DCC-GARCH","garch"),("aDCC-EGARCH","egarch"),("aDCC-GJR-GARCH","gjr")]:
        children=[html.H3(model),html.P(tr(language,f"model.{model}.does")),formula(key),html.P(tr(language,f"math.{key}")),html.P(tr(language,f"model.{model}.limits"),className="method-note")]
        if key!="markowitz":
            children.append(html.Details([html.Summary(tr(language,"math.detail")),formula("dcc" if key=="garch" else "adcc"),prose("math.dcc_note"),*([prose("math.adcc_note")] if key!="garch" else [])]))
        sections.append(html.Section(children))
    return [html.H2(tr(language,"models.title")),html.P(tr(language,"math.common")),formula("common"),html.Div(sections,className="model-math"),html.H3(tr(language,"math.symbols")),prose("math.legend"),formula("symbols"),html.P(tr(language,"models.note"),className="method-note"),html.Details([html.Summary(tr(language,"math.optimization")),*[formula(k) for k in ["bl","sharpe","caps","costs"]],prose("math.bl_note"),prose("math.cap_note"),html.P(tr(language,"math.cost_note"))])]
