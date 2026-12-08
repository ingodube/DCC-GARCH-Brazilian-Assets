from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import parse_qs

import diskcache
import pandas as pd
import plotly.graph_objects as go
from dash import Dash, DiskcacheManager, Input, Output, State, callback, clientside_callback, ctx, dcc, html, no_update

from portfolio_lab import data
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

BACKGROUND_CACHE = diskcache.Cache(str(Path(__file__).resolve().parent / ".cache"))
app = Dash(
    __name__,
    title="Portfolio Comparison Dashboard",
    update_title=None,
    suppress_callback_exceptions=True,
    background_callback_manager=DiskcacheManager(BACKGROUND_CACHE),
)
server = app.server

NAVIGATION = ("overview", "performance", "allocation", "risk", "methodology")
INFO_TARGETS = {
    "frequency": "help.frequency",
    "mean": "help.mean",
    "cost": "help.cost",
    "limits": "help.limits",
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


def slider(identifier: str, value: float) -> dcc.Slider:
    return dcc.Slider(
        id=identifier,
        min=0,
        max=100,
        step=1,
        value=int(value * 100),
        marks={0: "0", 25: "25", 50: "50", 75: "75", 100: "100%"},
        tooltip={"placement": "bottom", "always_visible": False},
        className="scenario-slider",
    )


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
        return html.Div(dcc.Graph(figure=figure, config=config), className="figure-block", role="img", **{"aria-label": label})
    if language is None or revision is None:
        raise ValueError("Interactive graphs require language and revision")
    bounds = (figure.layout.meta or {}).get("touch_zoom")
    if not bounds:
        raise ValueError(f"Interactive graph {graph_id} has no touch-zoom bounds")
    figure.update_layout(uirevision=revision, dragmode="zoom")
    return html.Div(
        [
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
        className="figure-block interactive-plot",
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
        className=f"table-wrap {class_name}",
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
    returns = [results[model]["metrics"]["cumulative_return_net"] for model in data.PRIMARY_MODELS]
    risks = [results[model]["metrics"]["annualized_volatility"] for model in data.PRIMARY_MODELS]
    summary = tr(
        language,
        "overview.summary_family",
        return_min=format_percent(min(returns), language),
        return_max=format_percent(max(returns), language),
        risk_min=format_percent(min(risks), language),
        risk_max=format_percent(max(risks), language),
    )
    return html.Section(
        [
            html.H1(tr(language, "overview.title")),
            html.P(summary, className="lead"),
            metric_comparison_strip(
                results,
                language,
                [
                    ("metrics.net_return", "cumulative_return_net", True, 2, None),
                    ("metrics.volatility", "annualized_volatility", True, 2, None),
                    ("metrics.sharpe", "sharpe_cdi", False, 2, None),
                    ("metrics.drawdown", "max_drawdown", True, 2, "drawdown"),
                ],
            ),
            graph(
                wealth_figure(family_daily, language),
                tr(language, "overview.wealth_title"),
                language,
                "wealth-chart",
                family_payload["family_id"],
                "time-series",
            ),
            html.P(tr(language, "scenario.compare_note"), className="method-note"),
        ],
        className="content-section",
    )


def performance_page(language: str, family_payload: dict) -> html.Section:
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
            ),
        ],
        className="content-section",
    )


def allocation_page(language: str, family_payload: dict) -> html.Section:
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
            html.H2(tr(language, "allocation.class_title")),
            html.Div(
                [
                    graph(
                        class_allocation_figure(weights[model], model, language),
                        f"{tr(language, 'allocation.class_title')} — {model}",
                    )
                    for model in data.PRIMARY_MODELS
                ],
                className="method-visual-grid allocation-donut-grid",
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
        className="content-section",
    )


def risk_page(language: str, family_payload: dict) -> html.Section:
    results = family_results(family_payload)
    return html.Section(
        [
            html.H1(tr(language, "risk.title")),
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
        className="content-section",
    )


def methodology_page(language: str) -> html.Section:
    return html.Section(
        [
            html.H1(tr(language, "methodology.title")),
            html.P(tr(language, "methodology.body"), className="lead"),
            html.Hr(),
            html.P(tr(language, "methodology.scope")),
            html.P(tr(language, "methodology.validation")),
        ],
        className="content-section methodology-page",
    )


def render_page(language: str, page: str, family_payload: dict) -> html.Section:
    renderers = {
        "overview": lambda: overview_page(language, family_payload),
        "performance": lambda: performance_page(language, family_payload),
        "allocation": lambda: allocation_page(language, family_payload),
        "risk": lambda: risk_page(language, family_payload),
        "methodology": lambda: methodology_page(language),
    }
    return renderers.get(page, renderers["overview"])()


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
                            html.P([tr(language, "author.education"), " ", html.Strong(tr(language, "author.university"))]),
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


def app_layout() -> html.Div:
    initial_family = run_scenario_family(default_request())
    return html.Div(
        [
            dcc.Location(id="url", refresh=False),
            dcc.Interval(id="initial-language", interval=1, max_intervals=0),
            dcc.Store(id="language-store", data=DEFAULT_LANGUAGE, storage_type="local"),
            dcc.Store(id="navigation-store", data="overview"),
            dcc.Store(id="comparison-store", data=initial_family.to_payload()),
            dcc.Store(id="scenario-message-key", data=""),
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
                [html.Button(id=f"nav-{name}", className="nav-link") for name in NAVIGATION],
                id="main-navigation",
                className="main-nav",
                **{"aria-label": tr(DEFAULT_LANGUAGE, "accessibility.primary_navigation")},
            ),
            html.Div(
                [
                    html.Aside(
                        [
                            html.H2(id="scenario-title"),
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
                            html.Div(
                                [html.H3(id="class-limits-label"), information_tip("limits")],
                                className="section-heading-row",
                            ),
                            scenario_control(
                                "class-Acao-label",
                                "cap-Acao",
                                data.OFFICIAL_CLASS_CAPS["Acao"],
                                "class-Acao",
                            ),
                            scenario_control(
                                "class-ETF-bolsa-label",
                                "cap-ETF-bolsa",
                                data.OFFICIAL_CLASS_CAPS["ETF bolsa"],
                                "class-ETF-bolsa",
                            ),
                            scenario_control(
                                "class-FII-label", "cap-FII", data.OFFICIAL_CLASS_CAPS["FII"], "class-FII"
                            ),
                            scenario_control(
                                "class-ETF-renda-fixa-label",
                                "cap-ETF-renda-fixa",
                                data.OFFICIAL_CLASS_CAPS["ETF renda fixa"],
                                "class-ETF-renda-fixa",
                            ),
                            scenario_control(
                                "class-Cambio-label",
                                "cap-Cambio",
                                data.OFFICIAL_CLASS_CAPS["Cambio"],
                                "class-Cambio",
                            ),
                            scenario_control(
                                "class-Cripto-label",
                                "cap-Cripto",
                                data.OFFICIAL_CLASS_CAPS["Cripto"],
                                "class-Cripto",
                            ),
                            scenario_control("asset-cap-label", "asset-cap", data.OFFICIAL_ASSET_CAP),
                            html.Div(
                                id="scenario-message",
                                className="scenario-message",
                                role="status",
                                **{"aria-live": "polite"},
                            ),
                            html.Button(id="apply-scenario", className="primary-action", n_clicks=0),
                            html.Button(id="reset-scenario", className="text-action", n_clicks=0),
                            html.Button(id="download-scenario", className="text-action", n_clicks=0),
                        ],
                        id="scenario-panel",
                        className="scenario-panel",
                    ),
                    html.Main(id="main-content", className="main-content"),
                ],
                id="app-body",
                className="app-body",
            ),
            html.Section(
                author_card(DEFAULT_LANGUAGE),
                id="author-section",
                className="author-section",
                **{"aria-labelledby": "author-name"},
            ),
            html.Footer(id="disclaimer", className="app-footer"),
        ],
        id="app-shell",
        lang=DEFAULT_LANGUAGE,
    )


app.layout = app_layout

clientside_callback(
    """function(title) { document.title = title; return title; }""",
    Output("document-title-store", "data"),
    Input("app-title", "children"),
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
        return "en", "?lang=en"
    if trigger == "language-pt":
        return "pt-BR", "?lang=pt-BR"
    query = parse_qs((search or "").lstrip("?"))
    language = query.get("lang", [stored_language or DEFAULT_LANGUAGE])[0]
    if language not in {"en", "pt-BR"}:
        language = DEFAULT_LANGUAGE
    return language, f"?lang={language}"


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
    Output("navigation-store", "data"),
    *[Input(f"nav-{name}", "n_clicks") for name in NAVIGATION],
    prevent_initial_call=True,
)
def navigate(*_clicks):
    trigger = ctx.triggered_id
    return trigger.removeprefix("nav-") if trigger else "overview"


@callback(
    *[Output(f"nav-{name}", "className") for name in NAVIGATION],
    Output("scenario-panel", "hidden"),
    Output("app-body", "className"),
    Input("navigation-store", "data"),
)
def active_navigation(active: str):
    navigation_classes = tuple("nav-link active" if name == active else "nav-link" for name in NAVIGATION)
    is_overview = active == "overview"
    body_class = "app-body" if is_overview else "app-body content-only"
    return (*navigation_classes, not is_overview, body_class)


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
    Output("comparison-store", "data"),
    Output("scenario-message-key", "data"),
    Output("frequency-select", "value"),
    Output("mean-select", "value"),
    Output("cost-select", "value"),
    *[
        Output(identifier, "value")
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
    Input("apply-scenario", "n_clicks"),
    Input("reset-scenario", "n_clicks"),
    State("frequency-select", "value"),
    State("mean-select", "value"),
    State("cost-select", "value"),
    *[
        State(identifier, "value")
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
    prevent_initial_call=True,
    background=True,
    running=[
        (Output("apply-scenario", "disabled"), True, False),
        (Output("reset-scenario", "disabled"), True, False),
        (Output("scenario-message", "className"), "scenario-message running", "scenario-message"),
    ],
)
def calculate_scenario(
    _apply,
    _reset,
    frequency,
    mean_id,
    cost,
    cap_acao,
    cap_etf,
    cap_fii,
    cap_rf,
    cap_fx,
    cap_crypto,
    asset_cap,
):
    if ctx.triggered_id == "reset-scenario":
        request = default_request()
        family = run_scenario_family(request)
        defaults = [int(data.OFFICIAL_CLASS_CAPS[name] * 100) for name in data.CLASS_ORDER] + [25]
        return (
            family.to_payload(),
            "",
            request.frequency,
            request.mean_id,
            request.cost_scenario,
            *defaults,
        )
    caps = dict(zip(data.CLASS_ORDER, [cap_acao, cap_etf, cap_fii, cap_rf, cap_fx, cap_crypto], strict=True))
    request = ScenarioRequest.create(
        "DCC-GARCH", frequency, mean_id, cost, asset_cap / 100, {key: value / 100 for key, value in caps.items()}
    )
    feasible, _capacity = validate_request(request)
    if not feasible:
        return no_update, "scenario.infeasible_capacity", *(no_update for _ in range(10))
    try:
        family = run_scenario_family(request)
    except (ValueError, RuntimeError):
        return no_update, "scenario.error", *(no_update for _ in range(10))
    return family.to_payload(), "", *(no_update for _ in range(10))


@callback(
    Output("scenario-message", "children"),
    Input("scenario-message-key", "data"),
    Input("language-store", "data"),
)
def translate_scenario_message(message_key: str, language: str):
    return tr(language, message_key) if message_key else ""


@callback(
    Output("main-content", "children"),
    Input("language-store", "data"),
    Input("navigation-store", "data"),
    Input("comparison-store", "data"),
)
def update_content(language: str, page: str, family_payload: dict):
    return render_page(language, page, family_payload)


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


if __name__ == "__main__":
    app.run(debug=False, host="127.0.0.1", port=8050)
