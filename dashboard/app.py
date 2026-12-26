from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path
from urllib.parse import parse_qs, urlencode
from uuid import uuid4

import diskcache
import pandas as pd
import plotly.graph_objects as go
from dash import Dash, DiskcacheManager, Input, Output, State, callback, clientside_callback, ctx, dcc, html, no_update

from portfolio_lab import data, executive, insights
from portfolio_lab.figures import (
    CLASS_COLORS,
    NAVY,
    TEAL,
    class_allocation_figure,
    performance_scatter,
    risk_figure,
    wealth_figure,
)
from portfolio_lab.i18n import DEFAULT_LANGUAGE, format_number, format_percent, tr
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family, validate_request

REPORT_JS = Path(__file__).parent / "assets" / "report" / "report.js"
REPORT_VERSION = sha256(REPORT_JS.read_bytes()).hexdigest()[:12] if REPORT_JS.exists() else "unbuilt"

BACKGROUND_CACHE = diskcache.Cache(str(Path(__file__).resolve().parent / ".cache"))
app = Dash(
    __name__,
    title="Which model best balances risk and return?",
    update_title=None,
    meta_tags=[{"name": "description", "content": tr("en", "app.description")}],
    assets_path_ignore=["report", "report-source"],
    external_scripts=[{"src": f"/assets/report/report.js?v={REPORT_VERSION}", "type": "module"}],
    suppress_callback_exceptions=True,
    background_callback_manager=DiskcacheManager(BACKGROUND_CACHE),
)
server = app.server

NAVIGATION = ("home", "configuration", "results", "allocation", "risk", "methodology")
INFO_TARGETS = {
    "frequency": "help.frequency",
    "mean": "help.mean",
    "cost": "help.cost",
    "limits": "help.limits",
    "asset-limit": "help.asset_cap",
    "class-Acao": "help.class.Acao",
    "class-ETF-bolsa": "help.class.ETF bolsa",
    "class-FII": "help.class.FII",
    "class-ETF-renda-fixa": "help.class.ETF renda fixa",
    "class-Cambio": "help.class.Cambio",
    "class-Cripto": "help.class.Cripto",
    "drawdown": "help.drawdown",
    "risk-volatility": "help.risk_volatility",
}
STATIC_INFO_TARGETS = tuple(
    identifier for identifier in INFO_TARGETS if identifier not in {"drawdown", "risk-volatility"}
)


def default_request() -> ScenarioRequest:
    return ScenarioRequest.create(
        covariance_model="DCC-GARCH",
        frequency="Estatico",
        mean_id="BL_moderado_liquidez",
        cost_scenario="base",
        asset_cap=data.OFFICIAL_ASSET_CAP,
        class_caps=data.OFFICIAL_CLASS_CAPS,
    )


UI_DEFAULTS = json.loads((Path(__file__).parent / "ui-defaults.json").read_text(encoding="utf-8"))

def slider(identifier: str, value: float) -> html.Div:
    return html.Div(dcc.Input(
        id=identifier,
        type="range",
        min=0,
        max=100,
        step=1,
        value=int(value * 100),
        className="portfolio-limit",
    ), className="scenario-slider")


def information_tip(identifier: str, language: str = DEFAULT_LANGUAGE) -> html.Span:
    tooltip_id = f"{identifier}-tooltip"
    return html.Span(
        [
            html.Button(
                tr(language, "accessibility.info_symbol"),
                id=f"{identifier}-info",
                className="info-icon",
                type="button",
                **{
                    "aria-label": tr(language, "accessibility.more_info"),
                    "aria-describedby": tooltip_id,
                },
            ),
            html.Span(
                tr(language, INFO_TARGETS[identifier]),
                id=tooltip_id,
                className="info-tooltip",
                role="tooltip",
            ),
        ],
        className="info-wrap",
    )


def field_label(label_id: str, control_id: str, info_id: str) -> html.Div:
    return html.Div(
        [html.Label(id=label_id, htmlFor=control_id), information_tip(info_id)],
        className="field-label-row",
    )


def scenario_control(label_id: str, slider_id: str, value: float, info_id: str | None = None) -> html.Div:
    label = html.Label(id=label_id)
    if info_id:
        label = html.Div([label, information_tip(info_id)], className="class-label-row")
    return html.Div(
        [
            html.Div(
                [label, html.Output(children=f"{value:.0%}", id=f"{slider_id}-value")],
                className="control-heading",
            ),
            slider(slider_id, value),
            html.Small(id=f"{slider_id}-minimum",className="limit-minimum"),
        ],
        className="scenario-control",
    )


def mean_options(language: str) -> list[dict[str, str]]:
    return [{"label": tr(language, f"mean.{mean_id}.label"), "value": mean_id} for mean_id in data.available_means()]


def graph(
    figure: go.Figure,
    label: str,
    language: str | None = None,
    graph_id: str | None = None,
    revision: str | None = None,
    interaction_mode: str = "none",
) -> html.Div:
    config = {"displayModeBar": False, "responsive": True, "showTips": False}
    if graph_id is None:
        return html.Div(
            dcc.Graph(figure=figure, config=config), className="figure-block", role="img", **{"aria-label": label}
        )
    if language is None or revision is None:
        raise ValueError("Interactive graphs require language and revision")
    bounds = (figure.layout.meta or {}).get("touch_zoom")
    if not bounds:
        raise ValueError(f"Interactive graph {graph_id} has no touch-zoom bounds")
    figure.update_layout(uirevision=revision, dragmode="zoom")
    return html.Div(
        [
            *([html.H2(label)] if graph_id in ("wealth-chart", "performance-chart") else []),
            *([html.Div(tr(language, "overview.wealth_y"), className="axis-caption")] if graph_id == "wealth-chart" else []),
            html.Div(
                html.Button(
                    tr(language, "chart.reset_zoom"),
                    className="zoom-reset",
                    disabled=True,
                    tabIndex=-1,
                    **{"aria-label": tr(language, "chart.reset_zoom_accessible")},
                ),
                className="zoom-toolbar",
            ),
            dcc.Graph(
                id=graph_id,
                figure=figure,
                config={**config, "doubleClick": "reset", "scrollZoom": False},
            ),
            *(
                [html.Span(tr(language, "chart.time_series_touch_instruction"), className="sr-only")]
                if interaction_mode == "time-series"
                else []
            ),
        ],
        className="figure-block interactive-plot" + ({"wealth-chart": " wealth-figure", "performance-chart": " scatter-figure"}.get(graph_id, "")),
        role="group",
        **{
            "aria-label": label,
            "data-chart-id": graph_id,
            "data-zoom-revision": revision,
            "data-zoom-bounds": json.dumps(bounds, separators=(",", ":")),
            "data-touch-mode": interaction_mode,
        },
    )


def shared_legend(items: list[tuple[str, str]], label: str, variant: str) -> html.Div:
    return html.Div(
        [
            html.Div(
                [
                    html.Span(
                        className="shared-legend-swatch",
                        style={
                            "backgroundColor": color,
                            "display": "inline-block",
                            "width": "10px",
                            "height": "10px",
                            "marginRight": "7px",
                            "verticalAlign": "middle",
                        },
                        **{"aria-hidden": "true"},
                    ),
                    html.Span(text),
                ],
                className="shared-legend-item",
                role="listitem",
            )
            for text, color in items
        ],
        className=f"shared-figure-legend {variant}-shared-legend",
        role="list",
        **{"aria-label": label},
    )


def metric_comparison_item(
    label: str,
    values: dict[str, str],
    language: str,
    info_id: str | None = None,
) -> html.Div:
    heading: html.Div | str = label
    if info_id:
        heading = html.Div([html.Span(label), information_tip(info_id, language)], className="metric-heading-row")
    return html.Div(
        [
            html.Div(heading, className="metric-comparison-label"),
            *[
                html.Div(
                    [html.Span(model, className="metric-method"), html.Span(values[model], className="metric-number")],
                    className="metric-method-row",
                )
                for model in data.PRIMARY_MODELS
            ],
        ],
        className="metric-comparison-item",
    )


def simple_table(headers: list[str], rows: list[list[object]], class_name: str = "data-table") -> html.Div:
    return html.Div(
        html.Table(
            [html.Thead(html.Tr([html.Th(header) for header in headers]))]
            + [html.Tbody([html.Tr([html.Td(value) for value in row]) for row in rows])]
        ),
        className=f"table-wrap {class_name}", tabIndex=0,
    )


def payload_frame(payload: dict, key: str, date_columns: tuple[str, ...] = ()) -> pd.DataFrame:
    frame = pd.DataFrame(payload[key])
    for column in date_columns:
        if column in frame:
            frame[column] = pd.to_datetime(frame[column])
    return frame


def family_results(family_payload: dict) -> dict[str, dict]:
    return {model: family_payload["results"][model] for model in data.PRIMARY_MODELS}


def format_metric_values(
    results: dict[str, dict], key: str, language: str, percentage: bool, digits: int = 2
) -> dict[str, str]:
    formatter = format_percent if percentage else format_number
    return {model: formatter(results[model]["metrics"][key], language, digits) for model in data.PRIMARY_MODELS}


def metric_comparison_strip(results: dict[str, dict], language: str, specs: list[tuple]) -> html.Div:
    return html.Div(
        [
            metric_comparison_item(
                tr(language, label_key),
                format_metric_values(results, metric_key, language, percentage, digits),
                language,
                info_id,
            )
            for label_key, metric_key, percentage, digits, info_id in specs
        ],
        className="metric-strip metric-comparison-strip",
    )


def family_daily_export(family_payload: dict) -> pd.DataFrame:
    frames = []
    for model, payload in family_results(family_payload).items():
        frame = payload_frame(payload, "daily", ("date",))
        frame.insert(0, "covariance_model", model)
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)


def overview_page(language: str, family_payload: dict) -> html.Section:
    results = family_results(family_payload)
    family_daily = {model: payload_frame(results[model], "daily", ("date",)) for model in data.PRIMARY_MODELS}
    return html.Section(
        [

            graph(
                wealth_figure(family_daily, language),
                tr(language, "overview.wealth_title"),
                language,
                "wealth-chart",
                family_payload["family_id"],
                "time-series",
            ),
            html.P(tr(language, "scenario.compare_note"), className="method-note"),
            html.P(tr(language, "executive.caution"), className="method-note"),
        ],
        className="content-section",
    )


def performance_page(language: str, family_payload: dict, view=None) -> html.Section:
    results = family_results(family_payload)
    metrics_by_model = {model: results[model]["metrics"] for model in data.PRIMARY_MODELS}
    metric_keys = [
        ("metrics.net_return", "cumulative_return_net", True, 2),
        ("metrics.volatility", "annualized_volatility", True, 2),
        ("metrics.sharpe", "sharpe_cdi", False, 2),
        ("metrics.sortino", "sortino_cdi", False, 2),
        ("metrics.drawdown", "max_drawdown", True, 2),
        ("metrics.calmar", "calmar", False, 2),
        ("metrics.var95", "var_95", True, 2),
        ("metrics.es95", "es_95", True, 2),
    ]
    rows = [
        [
            model,
            *[
                (format_percent if percentage else format_number)(metrics_by_model[model][key], language, digits)
                for _label_key, key, percentage, digits in metric_keys
            ],
        ]
        for model in data.PRIMARY_MODELS
    ]
    return html.Section(
        [
            html.H1(tr(language, "performance.title")),
            *overview_page(language, family_payload).children,
            *executive.top(family_payload, language),
            executive.simulation(family_payload, language, view or default_view()),
            graph(
                performance_scatter(metrics_by_model, language),
                tr(language, "performance.scatter_title"),
                language,
                "performance-chart",
                family_payload["family_id"],
            ),
            html.H2(tr(language, "performance.table_title")),
            simple_table(
                [tr(language, "table.method"), *[tr(language, item[0]) for item in metric_keys]],
                rows,
                "metric-detail",
            ),
        ],
        className="content-section performance-page",
    )


def allocation_page(language: str, family_payload: dict, view=None) -> html.Section:
    results = family_results(family_payload)
    weights = {
        model: payload_frame(results[model], "weights", ("rebalance_date", "application_end"))
        for model in data.PRIMARY_MODELS
    }
    latest: dict[str, pd.DataFrame] = {}
    for model, frame in weights.items():
        date = frame["rebalance_date"].max()
        latest[model] = frame[frame["rebalance_date"] == date][
            ["asset", "original_ticker", "class", "target_weight"]
        ].copy()
    merged = latest[data.PRIMARY_MODELS[0]][["asset", "original_ticker", "class"]].copy()
    for model in data.PRIMARY_MODELS:
        model_weights = latest[model][["asset", "target_weight"]].rename(columns={"target_weight": model})
        merged = merged.merge(model_weights, on="asset", how="left")
    merged["maximum_weight"] = merged[list(data.PRIMARY_MODELS)].max(axis=1)
    merged = merged.sort_values("maximum_weight", ascending=False)
    rows = [
        [
            row["original_ticker"],
            tr(language, f"class.{row['class']}"),
            *[format_percent(row[model], language) for model in data.PRIMARY_MODELS],
        ]
        for row in merged.to_dict("records")
    ]
    binding_rows = [
        [
            model,
            ", ".join(tr(language, f"class.{name}") for name in results[model]["binding_constraints"])
            if results[model]["binding_constraints"]
            else tr(language, "scenario.none_binding"),
        ]
        for model in data.PRIMARY_MODELS
    ]
    return html.Section(
        [
            html.H1(tr(language, "allocation.title")),
            metric_comparison_strip(
                results,
                language,
                [
                    ("allocation.hhi", "average_hhi", False, 3, None),
                    ("allocation.effective_assets", "minimum_effective_assets", False, 2, None),
                    ("allocation.max_weight", "maximum_weight", True, 2, None),
                    ("metrics.cost", "total_cost_fraction", True, 3, None),
                ],
            ),
            dcc.RadioItems(
                id="allocation-mode",
                options=[
                    {"label": tr(language, "allocation.latest"), "value": False},
                    {"label": tr(language, "allocation.evolution"), "value": True},
                ],
                value=(view or default_view())["evolution"],
                className="view-toggle",
            ),
            html.Div(executive.evolution(family_payload, language), hidden=not (view or default_view())["evolution"]),
            html.H2(tr(language, "allocation.class_title"), hidden=(view or default_view())["evolution"]),
            html.Div(
                [
                    graph(
                        class_allocation_figure(weights[model], model, language),
                        f"{tr(language, 'allocation.class_title')} — {model}",
                    )
                    for model in data.PRIMARY_MODELS
                ],
                className="method-visual-grid allocation-donut-grid",
                hidden=(view or default_view())["evolution"],
            ),
            shared_legend(
                [(tr(language, f"class.{name}"), CLASS_COLORS[name]) for name in data.CLASS_ORDER],
                tr(language, "accessibility.allocation_legend"),
                "allocation",
            ),
            html.H2(tr(language, "scenario.binding")),
            simple_table([tr(language, "table.method"), tr(language, "scenario.binding")], binding_rows),
            html.H2(tr(language, "allocation.weights_title")),
            simple_table(
                [
                    tr(language, "allocation.asset"),
                    tr(language, "allocation.class"),
                    *data.PRIMARY_MODELS,
                ],
                rows,
                "weights-table",
            ),
        ],
        className="content-section allocation-page",
    )


def risk_page(language: str, family_payload: dict, view=None) -> html.Section:
    results = family_results(family_payload)
    return html.Section(
        [
            html.H1(tr(language, "risk.title")),
            executive.correlation(family_payload, language, view or default_view()),
            html.Div(
                [
                    html.H2(tr(language, "risk.predicted_vs_realized")),
                    information_tip("risk-volatility", language),
                ],
                className="section-heading-row analysis-heading-row",
            ),
            html.Div(
                [
                    graph(
                        risk_figure(
                            payload_frame(results[model], "risk", ("rebalance_date", "application_end")),
                            model,
                            language,
                            max(
                                0.01,
                                *(
                                    row[key]
                                    for result in results.values()
                                    for row in result["risk"]
                                    for key in ("predicted_annualized_volatility", "realized_annualized_volatility")
                                ),
                            )
                            * 1.1,
                        ),
                        f"{tr(language, 'risk.predicted_vs_realized')} — {model}",
                        language,
                        f"risk-chart-{model.lower().replace(' ', '-').replace('_', '-')}",
                        family_payload["family_id"],
                    )
                    for model in data.PRIMARY_MODELS
                ],
                className="method-visual-grid risk-method-grid",
            ),
            shared_legend(
                [
                    (tr(language, "risk.predicted"), NAVY),
                    (tr(language, "risk.realized"), TEAL),
                ],
                tr(language, "accessibility.risk_legend"),
                "risk",
            ),
        ],
        className="content-section risk-page",
    )


def methodology_page(language: str) -> html.Section:
    return html.Section(
        [
            html.H1(tr(language, "methodology.title")),
            html.P(tr(language, "methodology.body"), className="lead"),
            html.Hr(),
            html.P(tr(language, "methodology.scope")),
            html.P(tr(language, "methodology.validation")),
            *executive.methods(language),
        ],
        className="content-section methodology-page",
    )


def render_page(language: str, page: str, family_payload: dict, view=None) -> html.Section:
    renderers = {
        "home": lambda: html.Section([html.H1(tr(language,"home.title")),html.P(tr(language,"home.context")),html.P(tr(language,"home.models")),html.Button([html.Strong(tr(language,"home.start"))],id="start-simulation",className="start-card")],className="home-page"),
        "configuration": lambda: None,
        "results": lambda: performance_page(language, family_payload, view),
        "allocation": lambda: allocation_page(language, family_payload, view),
        "risk": lambda: risk_page(language, family_payload, view),
        "methodology": lambda: methodology_page(language),
    }
    return renderers.get(page, renderers["home"])()


def author_card(language: str) -> html.Div:
    links = []
    for key, url in (
        ("author.github", "https://github.com/ingodube"),
        ("author.linkedin", "https://www.linkedin.com/in/ingo-dube-ab5b68234/"),
    ):
        links.append(
            html.A(
                [
                    tr(language, key),
                    html.Span("↗", **{"aria-hidden": "true"}),
                    html.Span(tr(language, "author.new_tab"), className="sr-only"),
                ],
                href=url,
                target="_blank",
                rel="noopener noreferrer",
            )
        )
    return html.Div(
        [
            html.Img(
                src=app.get_asset_url("images/ingo-dube-souza.png"),
                width=128,
                height=128,
                alt=tr(language, "author.portrait_alt"),
                className="author-portrait",
            ),
            html.Div(
                [
                    html.P(tr(language, "author.created_by"), className="author-label"),
                    html.H2(tr(language, "author.name"), id="author-name"),
                    html.Div(
                        [
                            html.P(
                                [tr(language, "author.education"), " ", html.Strong(tr(language, "author.university"))]
                            ),
                            html.P([tr(language, "author.role"), " ", html.Strong(tr(language, "author.employer"))]),
                        ],
                        className="author-credentials",
                    ),
                    html.Blockquote(tr(language, "author.quote"), lang="en"),
                    html.Div(links, className="author-links"),
                ],
                className="author-copy",
            ),
            html.Span("σ²", className="author-symbol", **{"aria-hidden": "true"}),
        ],
        className="author-card",
    )


def default_view():
    return dict(
        amount=100000, start="2025-01-02", model="DCC-GARCH", assets=insights.DEFAULT_ASSETS, step=0, evolution=False
    )


def app_layout() -> html.Div:
    initial_family = run_scenario_family(default_request())
    return html.Div(
        [
            dcc.Location(id="url", refresh=False),
            dcc.Interval(id="initial-language", interval=1, max_intervals=0),
            dcc.Store(id="language-store", data=DEFAULT_LANGUAGE, storage_type="local"),
            dcc.Store(id="navigation-store", data="home"),
            dcc.Store(id="applied-view-store"),
            dcc.Store(id="compute-busy",data=False),
            dcc.Store(id="ui-session",data=uuid4().hex),
            dcc.Store(id="amount-locale",data="en"),
            dcc.Store(id="comparison-store", data=initial_family.to_payload()),
            dcc.Store(id="scenario-message-key", data=""),
            dcc.Store(id="view-store", data=default_view()),
            dcc.Store(id="shared-settings"),
            dcc.Store(id="limit-minima"),
            dcc.Store(id="limit-universe",data={"classes":list(data.CLASS_ORDER),"counts":[int((data.assets()["class"]==c).sum()) for c in data.CLASS_ORDER]}),
            dcc.Store(id="report-packet"),
            dcc.Store(id="export-status"),
            dcc.Store(id="document-title-store"),
            dcc.Download(id="scenario-download"),
            html.Header(
                [
                    html.Div(
                        [
                            html.Div(id="app-title", children=tr(DEFAULT_LANGUAGE, "app.title"), className="brand"),
                        ]
                    ),
                    html.Div(
                        [
                            html.Button(id="language-en", className="language-link"),
                            html.Span("|", className="language-divider"),
                            html.Button(id="language-pt", className="language-link"),
                        ],
                        id="language-switch",
                        className="language-switch",
                        **{"aria-label": tr(DEFAULT_LANGUAGE, "accessibility.language")},
                    ),
                ],
                className="app-header",
            ),
            html.Nav(
                [html.Button(id=f"nav-{name}", className="nav-link", disabled=name in {"results","allocation","risk"}, **{"data-page": name}) for name in NAVIGATION],
                id="main-navigation",
                className="main-nav",
                **{"aria-label": tr(DEFAULT_LANGUAGE, "accessibility.primary_navigation")},
            ),
            html.P(id="share-feedback", role="status"),
            html.Div(
                [
                    html.Aside(
                        [
                            html.H1(id="scenario-title"),
                            html.Div([
                                html.Div([
                                    html.Div(html.Label([html.Span(id="amount-label"),dcc.Input(id="simulation-amount",type="text",inputMode="decimal",value="100,000.00",debounce=True)]),className="inline-controls"),
                                    html.H2(id="construction-label"),
                                    html.Div(
                                        [
                                            field_label("frequency-label", "frequency-select", "frequency"),
                                            dcc.Dropdown(
                                                id="frequency-select",
                                                options=[
                                                    {"label": tr("en", f"frequency.{value}"), "value": value}
                                                    for value in data.FREQUENCIES
                                                ],
                                                value="Estatico",
                                                clearable=False,
                                            ),
                                        ],
                                        className="select-control",
                                    ),
                                    html.Div(
                                        [
                                            field_label("mean-label", "mean-select", "mean"),
                                            dcc.Dropdown(
                                                id="mean-select",
                                                options=mean_options(DEFAULT_LANGUAGE),
                                                value="BL_moderado_liquidez",
                                                clearable=False,
                                            ),
                                        ],
                                        className="select-control",
                                    ),
                                    html.Div(
                                        [
                                            field_label("cost-label", "cost-select", "cost"),
                                            dcc.Dropdown(
                                                id="cost-select",
                                                options=[
                                                    {"label": tr("en", f"cost.{value}"), "value": value}
                                                    for value in ("baixo", "base", "alto")
                                                ],
                                                value="base",
                                                clearable=False,
                                            ),
                                        ],
                                        className="select-control",
                                    ),
                                ], className="settings-fields"),
                                html.Div([
                                    html.Div(
                                        [html.H3(id="class-limits-label"), information_tip("limits")],
                                        className="section-heading-row",
                                    ),
                                    scenario_control(
                                        "class-Acao-label",
                                        "cap-Acao",
                                        UI_DEFAULTS["class_cap_percent"]/100,
                                        "class-Acao",
                                    ),
                                    scenario_control(
                                        "class-ETF-bolsa-label",
                                        "cap-ETF-bolsa",
                                        UI_DEFAULTS["class_cap_percent"]/100,
                                        "class-ETF-bolsa",
                                    ),
                                    scenario_control(
                                        "class-FII-label", "cap-FII", UI_DEFAULTS["class_cap_percent"]/100, "class-FII"
                                    ),
                                    scenario_control(
                                        "class-ETF-renda-fixa-label",
                                        "cap-ETF-renda-fixa",
                                        UI_DEFAULTS["class_cap_percent"]/100,
                                        "class-ETF-renda-fixa",
                                    ),
                                    scenario_control(
                                        "class-Cambio-label",
                                        "cap-Cambio",
                                        UI_DEFAULTS["class_cap_percent"]/100,
                                        "class-Cambio",
                                    ),
                                    scenario_control(
                                        "class-Cripto-label",
                                        "cap-Cripto",
                                        UI_DEFAULTS["class_cap_percent"]/100,
                                        "class-Cripto",
                                    ),
                                    scenario_control("asset-cap-label", "asset-cap", UI_DEFAULTS["asset_cap_percent"]/100, "asset-limit"),
                                ], className="settings-limits"),
                            ], className="settings-grid"),
                            html.Div(
                                id="scenario-message",
                                className="scenario-message",
                                role="status",
                                **{"aria-live": "polite"},
                            ),
                            html.Div([
                                html.Button(id="apply-scenario", className="primary-action", n_clicks=0),
                                html.Button(id="reset-scenario", className="text-action", n_clicks=0),
                            ], className="settings-actions"),
                            html.Button(id="download-scenario", hidden=True, n_clicks=0),
                        ],
                        id="scenario-panel",
                        hidden=True,
                        className="scenario-panel settings-panel",
                    ),
                    html.Main(id="main-content", className="main-content"),
                ],
                id="app-body",
                className="app-body",
            ),
            html.Section(id="export-section", className="export-bar"),
            html.Section(
                author_card(DEFAULT_LANGUAGE),
                id="author-section",
                className="author-section",
                **{"aria-labelledby": "author-name"},
            ),
            html.Footer(id="disclaimer", className="app-footer"),
        ],
        id="app-shell",
        className="app-shell",
        lang=DEFAULT_LANGUAGE,
    )


app.layout = app_layout

clientside_callback(
    """function(page) {
        window.scrollTo(0, 0);
        document.querySelectorAll('.main-nav button').forEach(button => {
            if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        return page;
    }""",
    Output("app-shell", "data-page"),
    Input("navigation-store", "data"),
)

clientside_callback(
    """function(title,language) { document.title = title; document.documentElement.lang=language; return title; }""",
    Output("document-title-store", "data"),
    Input("app-title", "children"),
    Input("language-store", "data"),
)


@callback(
    Output("language-store", "data"),
    Output("url", "search"),
    Input("initial-language", "n_intervals"),
    Input("language-en", "n_clicks"),
    Input("language-pt", "n_clicks"),
    State("url", "search"),
    State("language-store", "data"),
    prevent_initial_call=False,
)
def set_language(_interval: int, _en: int, _pt: int, search: str, stored_language: str):
    trigger = ctx.triggered_id
    if trigger == "language-en":
        return "en", "?" + urlencode(
            {**{k: v[0] for k, v in parse_qs((search or "").lstrip("?")).items()}, "lang": "en"}
        )
    if trigger == "language-pt":
        return "pt-BR", "?" + urlencode(
            {**{k: v[0] for k, v in parse_qs((search or "").lstrip("?")).items()}, "lang": "pt-BR"}
        )
    query = parse_qs((search or "").lstrip("?"))
    language = query.get("lang", [stored_language or DEFAULT_LANGUAGE])[0]
    if language not in {"en", "pt-BR"}:
        language = DEFAULT_LANGUAGE
    return language, "?" + urlencode({**{k: v[0] for k, v in query.items()}, "lang": language})


@callback(
    Output("app-title", "children"),
    *[Output(f"nav-{name}", "children") for name in NAVIGATION],
    Output("scenario-title", "children"),
    Output("frequency-label", "children"),
    Output("mean-label", "children"),
    Output("cost-label", "children"),
    Output("class-limits-label", "children"),
    *[
        Output(identifier, "children")
        for identifier in [
            "class-Acao-label",
            "class-ETF-bolsa-label",
            "class-FII-label",
            "class-ETF-renda-fixa-label",
            "class-Cambio-label",
            "class-Cripto-label",
            "asset-cap-label",
        ]
    ],
    Output("apply-scenario", "children"),
    Output("reset-scenario", "children"),
    Output("download-scenario", "children"),
    Output("disclaimer", "children"),
    Output("frequency-select", "options"),
    Output("mean-select", "options"),
    Output("cost-select", "options"),
    Output("language-en", "children"),
    Output("language-pt", "children"),
    Output("language-en", "className"),
    Output("language-pt", "className"),
    Output("language-switch", "aria-label"),
    Output("main-navigation", "aria-label"),
    Output("app-shell", "lang"),
    Input("language-store", "data"),
)
def translate_shell(language: str):
    nav = [tr(language, f"navigation.{name}") for name in NAVIGATION]
    class_labels = [tr(language, f"class.{name}") for name in data.CLASS_ORDER] + [tr(language, "scenario.asset_cap")]
    frequency_options = [{"label": tr(language, f"frequency.{value}"), "value": value} for value in data.FREQUENCIES]
    localized_mean_options = mean_options(language)
    cost_options = [{"label": tr(language, f"cost.{value}"), "value": value} for value in ("baixo", "base", "alto")]
    en_class = "language-link active" if language == "en" else "language-link"
    pt_class = "language-link active" if language == "pt-BR" else "language-link"
    return (
        tr(language, "app.title"),
        *nav,
        tr(language, "scenario.title"),
        tr(language, "scenario.frequency"),
        tr(language, "scenario.mean"),
        tr(language, "scenario.cost"),
        tr(language, "scenario.class_limits"),
        *class_labels,
        tr(language, "scenario.apply"),
        tr(language, "scenario.reset"),
        tr(language, "download.csv"),
        tr(language, "disclaimer.simulated_performance"),
        frequency_options,
        localized_mean_options,
        cost_options,
        tr(language, "language.english"),
        tr(language, "language.portuguese"),
        en_class,
        pt_class,
        tr(language, "accessibility.language"),
        tr(language, "accessibility.primary_navigation"),
        language,
    )


@callback(Output("author-section", "children"), Input("language-store", "data"))
def translate_author(language: str):
    return author_card(language)


@callback(
    *[Output(f"{identifier}-tooltip", "children") for identifier in STATIC_INFO_TARGETS],
    *[Output(f"{identifier}-info", "aria-label") for identifier in STATIC_INFO_TARGETS],
    Input("language-store", "data"),
)
def translate_information_tips(language: str):
    descriptions = [tr(language, INFO_TARGETS[identifier]) for identifier in STATIC_INFO_TARGETS]
    labels = [tr(language, "accessibility.more_info") for _ in STATIC_INFO_TARGETS]
    return (*descriptions, *labels)


@callback(
    Output("navigation-store", "data", allow_duplicate=True),
    *[Input(f"nav-{name}", "n_clicks") for name in NAVIGATION],
    Input("start-simulation","n_clicks",allow_optional=True),
    prevent_initial_call=True,
)
def navigate(*_clicks):
    trigger = ctx.triggered_id
    if trigger=="start-simulation" and not _clicks[-1]:
        return no_update
    return "configuration" if trigger=="start-simulation" else trigger.removeprefix("nav-") if trigger else "home"


@callback(
    *[Output(f"nav-{name}", "className") for name in NAVIGATION],
    Output("share-feedback","hidden"),
    Output("scenario-panel", "hidden"),
    Output("app-body", "className"),
    Input("navigation-store", "data"),
)
def active_navigation(active: str):
    navigation_classes = tuple("nav-link active" if name == active else "nav-link" for name in NAVIGATION)
    is_overview = active == "configuration"
    body_class = "app-body content-only"
    return (*navigation_classes, not is_overview, not is_overview, body_class)


@callback(
    *[
        Output(f"{identifier}-value", "children")
        for identifier in [
            "cap-Acao",
            "cap-ETF-bolsa",
            "cap-FII",
            "cap-ETF-renda-fixa",
            "cap-Cambio",
            "cap-Cripto",
            "asset-cap",
        ]
    ],
    *[
        Input(identifier, "value")
        for identifier in [
            "cap-Acao",
            "cap-ETF-bolsa",
            "cap-FII",
            "cap-ETF-renda-fixa",
            "cap-Cambio",
            "cap-Cripto",
            "asset-cap",
        ]
    ],
)
def update_slider_values(*values):
    return tuple(f"{int(value)}%" for value in values)



@callback(
    *[Output(identifier,"value") for identifier in ["frequency-select","mean-select","cost-select","cap-Acao","cap-ETF-bolsa","cap-FII","cap-ETF-renda-fixa","cap-Cambio","cap-Cripto","asset-cap"]],
    Output("simulation-amount","value",allow_duplicate=True),
    Output("scenario-message-key","data",allow_duplicate=True),
    Input("reset-scenario","n_clicks"),Input("shared-settings","data"),
    State("view-store","data"),State("language-store","data"),prevent_initial_call=True,
)
def populate_settings(_reset,shared,view,language):
    config=shared if ctx.triggered_id=="shared-settings" else None
    if config:
        return config["frequency"],config["mean_id"],config["cost_scenario"],*[config["class_caps"][c]*100 for c in data.CLASS_ORDER],config["asset_cap"]*100,format_number(view["amount"],language),""
    return "Estatico","BL_moderado_liquidez","base",*[UI_DEFAULTS["class_cap_percent"] for c in data.CLASS_ORDER],UI_DEFAULTS["asset_cap_percent"],format_number(100000,language),""


def parse_amount(text,language):
    import re
    pattern=r"(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?" if language=="pt-BR" else r"(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?"
    if not re.fullmatch(pattern,str(text).strip()):
        return None
    value=float(str(text).replace(".","").replace(",",".") if language=="pt-BR" else str(text).replace(",",""))
    return value if 0<value<=1e12 else None


@callback(Output("simulation-amount","value"),Output("amount-locale","data"),Input("simulation-amount","n_blur"),Input("language-store","data"),State("simulation-amount","value"),State("amount-locale","data"))
def normalize_amount(_blur,language,text,previous_language):
    value=parse_amount(text,previous_language if ctx.triggered_id=="language-store" else language)
    return (format_number(value,language) if value is not None else text),language


@callback(
    Output("comparison-store","data"),Output("scenario-message-key","data"),Output("applied-view-store","data"),Output("navigation-store","data",allow_duplicate=True),
    Input("apply-scenario","n_clicks"),
    *[State(identifier,"value") for identifier in ["frequency-select","mean-select","cost-select","cap-Acao","cap-ETF-bolsa","cap-FII","cap-ETF-renda-fixa","cap-Cambio","cap-Cripto","asset-cap","simulation-amount"]],
    State("language-store","data"),State("view-store","data"),State("ui-session","data"),prevent_initial_call=True,background=True,
    running=[(Output("compute-busy","data"),True,False),(Output("apply-scenario","disabled"),True,False),(Output("reset-scenario","disabled"),True,False),(Output("scenario-message","className"),"scenario-message running","scenario-message")],
)
def calculate_scenario(_apply,frequency,mean,cost,*values):
    *limits,amount_text,language,view,_session=values
    limits = [float(value) for value in limits]
    amount=parse_amount(amount_text,language)
    if amount is None:
        return no_update,"simulation.invalid",no_update,no_update
    request=ScenarioRequest.create("DCC-GARCH",frequency,mean,cost,limits[-1]/100,{c:v/100 for c,v in zip(data.CLASS_ORDER,limits[:-1],strict=True)})
    if not validate_request(request)[0]:
        return no_update,"scenario.infeasible_capacity",no_update,no_update
    try:
        family=run_scenario_family(request).to_payload()
    except (ValueError,RuntimeError):
        return no_update,"scenario.error",no_update,no_update
    return family,"",{**view,"amount":amount,"start":default_view()["start"]},"results"


@callback(*[Output(f"nav-{name}","disabled") for name in ["results","allocation","risk"]],Input("applied-view-store","data"))
def lock_results(applied):
    return (not bool(applied),)*3


@callback(Output("amount-label","children"),Output("construction-label","children"),Input("language-store","data"))
def translate_settings(language):
    return tuple(tr(language,k) for k in ["simulation.amount","scenario.construction"])


@callback(
    Output("scenario-message", "children"),
    Input("scenario-message-key", "data"),
    Input("language-store", "data"),Input("compute-busy","data"),
)
def translate_scenario_message(message_key: str, language: str, busy=False):
    if busy:
        return tr(language,"scenario.running")
    return tr(language, message_key) if message_key else ""


@callback(
    Output("main-content", "children"),
    Input("language-store", "data"),
    Input("navigation-store", "data"),
    Input("comparison-store", "data"),
    Input("view-store", "data"),Input("applied-view-store","data"),
)
def update_content(language: str, page: str, family_payload: dict, view, applied):
    if page in {"results","allocation","risk"} and not applied:
        return html.P(tr(language,"scenario.locked"))
    active_view={**view,**({k:applied[k] for k in ["amount","start"]} if applied else {})}
    return render_page(language, page, family_payload, active_view)


@callback(
    Output("scenario-download", "data"),
    Input("download-scenario", "n_clicks"),
    State("comparison-store", "data"),
    State("language-store", "data"),
    prevent_initial_call=True,
)
def download_scenario(_clicks: int, family_payload: dict, language: str):
    frame = family_daily_export(family_payload)
    filename = (
        "current_settings_method_daily_returns.csv"
        if language == "en"
        else "configuracoes_vigentes_retornos_diarios.csv"
    )
    return dcc.send_data_frame(frame.to_csv, filename, index=False)


@callback(
    Output("view-store", "data", allow_duplicate=True),
    Input("correlation-model", "value", allow_optional=True),
    Input("correlation-assets", "value", allow_optional=True),
    Input("correlation-step", "value", allow_optional=True),
    Input("allocation-mode", "value", allow_optional=True),
    State("view-store", "data"),
    prevent_initial_call=True,
)
def update_view(model, assets, step, evolution, previous):
    changes = {
        "correlation-model": ("model", model),
        "correlation-assets": ("assets", assets),
        "correlation-step": ("step", step),
        "allocation-mode": ("evolution", evolution),
    }
    update = previous.copy()
    if ctx.triggered_id in changes:
        key, value = changes[ctx.triggered_id]
        if value is not None:
            update[key] = value
    return update if update != previous else no_update


@callback(
    Output("shared-settings", "data"),
    Output("view-store", "data"),
    Output("navigation-store", "data", allow_duplicate=True),
    Output("share-feedback", "children"),
    Input("initial-language", "n_intervals"),
    State("url", "search"),
    prevent_initial_call="initial_duplicate",
)
def restore_link(_interval, search):
    query = parse_qs((search or "").lstrip("?"))
    if "v" not in query:
        return no_update, no_update, no_update, no_update
    try:
        if query["v"][0] not in {"1","2"}:
            raise ValueError("version")
        config = json.loads(query["config"][0])
        view = {**default_view(), **json.loads(query["view"][0])}
        request = ScenarioRequest.create(
            "DCC-GARCH",
            config["frequency"],
            config["mean_id"],
            config["cost_scenario"],
            config["asset_cap"],
            config["class_caps"],
        )
        if (
            request.frequency not in data.FREQUENCIES
            or request.mean_id not in data.available_means()
            or request.cost_scenario not in data.COST_BPS
            or not validate_request(request)[0]
        ):
            raise ValueError("config")
        if (
            view["start"] not in data.simple_returns().index.strftime("%Y-%m-%d")
            or not 0 < view["amount"] <= 1e12
            or view["model"] not in data.PRIMARY_MODELS
            or not 2 <= len(set(view["assets"])) <= 12
            or not set(view["assets"]) <= set(data.assets()["asset"])
            or not isinstance(view["step"], int)
            or not 0 <= view["step"] <= 11
        ):
            raise ValueError("view")
        page = query.get("page", ["overview"])[0]
        if page not in (*NAVIGATION,"overview","performance"):
            raise ValueError("page")
        legacy=view["start"]!=default_view()["start"]
        view["start"]=default_view()["start"]
        return config, view, "configuration", tr(query.get("lang",["en"])[0],"scenario.legacy_date" if legacy else "scenario.review")
    except (ValueError, KeyError, TypeError):
        return no_update, no_update, "configuration", tr(query.get("lang", ["en"])[0], "share.invalid")


@callback(
    Output("export-section", "children"),
    Output("report-packet", "data"),
    Input("language-store", "data"),
    Input("comparison-store", "data"),
    Input("view-store", "data"),
    Input("navigation-store", "data"),Input("applied-view-store","data"),
)
def export_section(language, family, view, page, applied):
    if page not in {"results","allocation","risk"} or not applied:
        return [],None
    view={**view,**{k:applied[k] for k in ["amount","start"]}}
    config = family["results"]["DCC-GARCH"]["request"].copy()
    config["class_caps"] = dict(config["class_caps"])
    packet = dict(
        language=language,amount=view["amount"],
        messages={"copied":tr(language,"export.copied"),"error":tr(language,"export.error")},
        lines=executive.summary_lines(family, language),
        family=family,
        config=config,
        version=__import__("datetime").date.today().isoformat(),
        benchmarks={
            strategy: selected.sort_values("date")["wealth"].tolist()
            for strategy, selected in data.benchmark_daily().groupby("strategy_id")
            if strategy in {"CDI", "IPCA_mais_6"}
        },
        view=view,
        page=page,
    )
    return [
        html.H2(tr(language, "export.title")),
        html.Div(
            [
                html.Button(tr(language, "download.csv" if kind == "daily" else f"export.{kind}"), id=f"export-{kind}")
                for kind in ["metrics", "weights", "daily", "simulation", "correlation", "pdf", "share"]
            ],
            className="export-actions",
        ),
        html.P(id="export-feedback", role="status"),
    ], packet


@callback(
    Output("scenario-download", "data", allow_duplicate=True),
    *[Input(f"export-{kind}", "n_clicks") for kind in ["metrics", "weights", "daily", "simulation", "correlation"]],
    State("report-packet", "data"),
    prevent_initial_call=True,
)
def extra_download(_metrics, _weights, _daily, _simulation, _correlation, packet):
    clicks = dict(zip(["metrics", "weights", "daily", "simulation", "correlation"],
                      [_metrics, _weights, _daily, _simulation, _correlation], strict=True))
    kind = (ctx.triggered_id or "").removeprefix("export-")
    if not packet or not clicks.get(kind):
        return no_update
    family = packet["family"]
    view = packet["view"]
    if kind == "metrics":
        rows = [dict(covariance_model=m, **r["metrics"]) for m, r in family["results"].items()]
    elif kind == "weights":
        rows = [dict(covariance_model=m, **r) for m, result in family["results"].items() for r in result["weights"]]
    elif kind == "daily":
        rows = family_daily_export(family).to_dict("records")
    elif kind == "simulation":
        rows = [
            {k: v for k, v in insights.simulate(family, m, view["start"], view["amount"]).items() if k != "daily"}
            for m in data.PRIMARY_MODELS
        ]
    else:
        frequency = packet["config"]["frequency"]
        dates = data.schedule().query("frequency==@frequency")["rebalance_date"].dt.strftime("%Y-%m-%d").tolist()
        date = dates[min(view["step"], len(dates) - 1)]
        assets = data.assets()["asset"].tolist()
        z = insights.correlations(frequency, date, view["model"], assets)
        rows = [
            dict(covariance_model=view["model"], forecast_date=date, asset_i=a, asset_j=b, correlation=z[i][j])
            for i, a in enumerate(assets)
            for j, b in enumerate(assets)
        ]
    return dcc.send_data_frame(
        pd.DataFrame(rows).to_csv,
        f"{'portfolio' if packet['language'] == 'en' else 'carteira'}-{kind}.csv",
        index=False,
    )


clientside_callback(
    """async function(pdf,share,packet){
 if(!packet || !dash_clientside.callback_context.triggered.length)return dash_clientside.no_update;
 const id=dash_clientside.callback_context.triggered[0].prop_id.split('.')[0];
 try{
 if(id==='export-pdf'&&pdf){await window.PortfolioReport.makeReport(packet);return '';}
 if(id==='export-share'&&share){const url=new URL(location.href);url.search='';for(const [key,value] of Object.entries({lang:packet.language,v:'2',page:packet.page,config:JSON.stringify(packet.config),view:JSON.stringify(Object.fromEntries(Object.entries(packet.view).filter(([key])=>key!=='start')))}))url.searchParams.set(key,value);await navigator.clipboard.writeText(url.toString());return packet.messages.copied;}
 }catch(e){console.error(e);return packet.messages.error;}
 return dash_clientside.no_update;
}""",
    Output("export-feedback", "children"),
    Input("export-pdf", "n_clicks"),
    Input("export-share", "n_clicks"),
    State("report-packet", "data"),
    prevent_initial_call=True,
)




LIMIT_IDS = ["cap-Acao", "cap-ETF-bolsa", "cap-FII", "cap-ETF-renda-fixa", "cap-Cambio", "cap-Cripto", "asset-cap"]
clientside_callback(
    """async function(...args) {
      const universe=args.pop();
      for(let i=0;i<100 && !window.PortfolioSettings;i++) await new Promise(r=>setTimeout(r,50));
      if(!window.PortfolioSettings) return Array(8).fill(dash_clientside.no_update);
      window.PortfolioSettings.setUniverse(universe);
      const trigger=dash_clientside.callback_context.triggered[0]?.prop_id.split('.')[0] || '';
      return window.PortfolioSettings.dashLimits(args,universe.classes,universe.counts,trigger);
    }""",
    *[Output(identifier,"value",allow_duplicate=True) for identifier in LIMIT_IDS],
    Output("limit-minima","data"),
    *[Input(identifier,"value") for identifier in LIMIT_IDS],
    State("limit-universe","data"),prevent_initial_call="initial_duplicate",
)

@callback(*[Output(f"{identifier}-minimum","children") for identifier in LIMIT_IDS],Input("limit-minima","data"),Input("language-store","data"))
def translate_minima(minima,language):
    return tuple(tr(language,"scenario.minimum",value=value) if value>0 else "" for value in (minima or [0]*7))


if __name__ == "__main__":
    app.run(debug=False, host="127.0.0.1", port=8050)
