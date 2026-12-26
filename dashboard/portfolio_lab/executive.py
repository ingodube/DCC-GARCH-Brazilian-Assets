"""Executive presentation and read-only exploration for the Dash reference UI."""

import json
from datetime import date
from pathlib import Path
from uuid import uuid4

import plotly.graph_objects as go
from dash import dcc, html

from portfolio_lab import data, insights
from portfolio_lab.figures import CLASS_COLORS, MODEL_COLORS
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


def model_name(model):
    marker = html.I(style={"background": MODEL_COLORS[model]}, **{"aria-hidden": "true"})
    return html.Span([marker, model], className="model-name")


def top(family, language):
    terms = ["return", "volatility", "drawdown", "Sharpe", "VaR"]

    def comparison(models, variant):
        heading = html.Tr([
            html.Th(tr(language, "table.method"), scope="col"),
            *[html.Th(model_name(model), scope="col") for model in models],
        ])
        rows = []
        for (label, key, direction), term in zip(insights.KPI, terms, strict=True):
            best = insights.leaders(family, key, direction)
            title = html.Div([tr(language, label), info(language, term)], className="metric-title")
            cells = [html.Th(title, scope="row")]
            formatter = format_number if key == "sharpe_cdi" else format_percent
            for model in models:
                value = formatter(family["results"][model]["metrics"][key], language)
                attributes = {"aria-label": value + " · " + tr(language, "kpi.best")} if model in best else {}
                cells.append(html.Td(value, className="metric-best" if model in best else "", **attributes))
            rows.append(html.Tr(cells))
        return html.Table([html.Thead(heading), html.Tbody(rows)], className=variant)

    models = data.PRIMARY_MODELS
    return [html.Section([
        html.Div([
            comparison(models, "all-models"),
            comparison(models[:2], "model-pair"),
            comparison(models[2:], "model-pair"),
        ], className="table-wrap kpi-matrix"),
        html.P(tr(language, "kpi.note"), className="method-note"),
    ], className="indicators")]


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
    columns = ["table.method", "simulation.final", "simulation.gain", "metrics.drawdown", "simulation.drop_money"]
    labels = [tr(language, key) for key in columns]
    rows = []
    for model in data.PRIMARY_MODELS:
        r = insights.simulate(family, model, view["start"], view["amount"])
        values = [
            format_currency(r["final_value"], language),
            format_currency(r["net_gain"], language),
            format_percent(r["max_drawdown"], language),
            format_currency(r["max_drawdown_amount"], language),
        ]
        rows.append(html.Tr([
            html.Th(model_name(model), scope="row"),
            *[html.Td(value, **{"data-label": label}) for label, value in zip(labels[1:], values, strict=True)],
        ]))
    return html.Section([
        html.H2(tr(language, "simulation.values")),
        html.Div(html.Table([
            html.Thead(html.Tr([html.Th(label, scope="col") for label in labels])),
            html.Tbody(rows),
        ]), className="table-wrap"),
        html.P(tr(language, "simulation.note"), className="method-note"),
    ], className="simulation")


def correlation(family, language, view):
    frequency = family["results"]["DCC-GARCH"]["request"]["frequency"]
    schedule = data.schedule().query("frequency == @frequency").sort_values("rebalance_date")
    dates = schedule["rebalance_date"].dt.strftime("%Y-%m-%d").tolist()
    step = min(view["step"], len(dates) - 1)
    universe = data.assets()
    selected = universe[universe["asset"].isin(view["assets"])]
    date_label = dates[step] if language == "en" else "/".join(reversed(dates[step].split("-")))
    z = insights.correlations(frequency, dates[step], view["model"], selected["asset"].tolist())
    figure = go.Figure(
        go.Heatmap(
            z=z,
            x=["BTC-BRL*" if r["class"] == "Cripto" else r["original_ticker"] for r in selected.to_dict("records")],
            y=["BTC-BRL*" if r["class"] == "Cripto" else r["original_ticker"] for r in selected.to_dict("records")],
            colorbar=dict(orientation="h", yref="container", y=0, yanchor="bottom", len=.88, thickness=12),
            zmin=-1,
            zmax=1,
            colorscale=[[0, "#8c510a"], [0.5, "#f5f5f5"], [1, "#01665e"]],
            hovertemplate="%{y} / %{x}: %{z:.2f}<extra></extra>",
        )
    )
    figure.update_layout(
        separators=",." if language=="pt-BR" else ".,",
        height=500,
        title=dict(text=f"{view['model']} · {date_label}", x=.5, xanchor="center", font=dict(size=16)),
        margin=dict(l=70, r=16, t=45, b=120),
        xaxis=dict(tickangle=-65, constrain="domain", automargin=True),
        yaxis=dict(autorange="reversed", automargin=True, scaleanchor="x", scaleratio=1, constrain="domain"),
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
                                date_label,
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
                dcc.Graph(figure=figure, config={"displayModeBar": False, "responsive": True}), className="figure-block heatmap"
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
            margin=dict(l=45, r=15, t=40, b=54),
            xaxis=dict(automargin=True, tickformat="%m/%Y" if language == "pt-BR" else "%b %Y"),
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
