import importlib
import json


def walk_components(component):
    if isinstance(component, (list, tuple)):
        for child in component:
            yield from walk_components(child)
        return
    if component is None or isinstance(component, (str, int, float)):
        return
    yield component
    yield from walk_components(getattr(component, "children", None))


def visible_text(component) -> str:
    if isinstance(component, str):
        return component
    if isinstance(component, (list, tuple)):
        return " ".join(visible_text(child) for child in component)
    if component is None:
        return ""
    return visible_text(getattr(component, "children", None))


def component_by_id(component, identifier):
    return next(item for item in walk_components(component) if getattr(item, "id", None) == identifier)


def components_by_class(component, class_name):
    return [item for item in walk_components(component) if class_name in str(getattr(item, "className", "")).split()]


def test_every_page_renders_in_both_languages():
    dashboard = importlib.import_module("app")
    family = dashboard.run_scenario_family(dashboard.default_request())
    family_payload = family.to_payload()
    assert dashboard.NAVIGATION == ("home", "configuration", "results", "allocation", "risk", "methodology")
    assert not hasattr(dashboard, "bitcoin_page")
    assert not hasattr(dashboard, "robustness_page")
    for language in ("en", "pt-BR"):
        for page in dashboard.NAVIGATION:
            rendered = dashboard.render_page(language, page, family_payload)
            if page == "configuration":
                continue
            assert rendered is not None
            text = visible_text(rendered).lower()
            assert "official" not in text
            assert "baseline" not in text
            assert "cenário oficial" not in text


def test_model_selector_is_removed_and_settings_are_overview_only():
    dashboard = importlib.import_module("app")
    layout = dashboard.app_layout()
    identifiers = {getattr(component, "id", None) for component in walk_components(layout)}
    assert "model-select" not in identifiers
    assert "scenario-store" not in identifiers

    overview_state = dashboard.active_navigation("configuration")
    allocation_state = dashboard.active_navigation("allocation")
    assert overview_state[-2:] == (False, "app-body content-only")
    assert allocation_state[-2:] == (True, "app-body content-only")


def test_family_export_contains_every_method():
    dashboard = importlib.import_module("app")
    family = dashboard.run_scenario_family(dashboard.default_request())
    exported = dashboard.family_daily_export(family.to_payload())
    assert exported["covariance_model"].drop_duplicates().tolist() == list(dashboard.data.PRIMARY_MODELS)
    assert len(exported) == sum(len(result.daily) for result in family.results.values())


def test_dynamic_information_tips_are_localized_when_page_is_created():
    dashboard = importlib.import_module("app")
    family_payload = dashboard.run_scenario_family(dashboard.default_request()).to_payload()

    overview = dashboard.executive.top(family_payload, "pt-BR")
    risk = dashboard.render_page("pt-BR", "risk", family_payload)

    drawdown_button = components_by_class(overview, "info-icon")[2].to_plotly_json()["props"]
    risk_button = component_by_id(risk, "risk-volatility-info").to_plotly_json()["props"]
    assert drawdown_button["aria-label"] == "Mais informações"
    assert risk_button["aria-label"] == "Mais informações"


def test_allocation_and_risk_have_one_localized_shared_legend():
    dashboard = importlib.import_module("app")
    family_payload = dashboard.run_scenario_family(dashboard.default_request()).to_payload()

    allocation = dashboard.render_page("pt-BR", "allocation", family_payload)
    risk = dashboard.render_page("en", "risk", family_payload)
    allocation_legends = components_by_class(allocation, "shared-figure-legend")
    risk_legends = components_by_class(risk, "shared-figure-legend")

    assert len(allocation_legends) == 1
    assert len(risk_legends) == 1
    assert "allocation-shared-legend" in allocation_legends[0].className
    assert "risk-shared-legend" in risk_legends[0].className
    assert allocation_legends[0].to_plotly_json()["props"]["aria-label"] == "Legenda das classes de ativos"
    assert risk_legends[0].to_plotly_json()["props"]["aria-label"] == "Risk-series legend"
    assert [visible_text(item).strip() for item in allocation_legends[0].children] == [
        "Ações individuais",
        "ETF de ações",
        "Fundos imobiliários (FIIs)",
        "ETF de renda fixa",
        "Exposição cambial",
        "Criptoativos",
    ]
    assert [visible_text(item).strip() for item in risk_legends[0].children] == [
        "Predicted volatility",
        "Realized volatility",
    ]
    for legend in (*allocation_legends, *risk_legends):
        for item in legend.children:
            assert item.to_plotly_json()["type"] == "Div"
            swatch_style = item.children[0].to_plotly_json()["props"]["style"]
            assert swatch_style["display"] == "inline-block"
            assert swatch_style["width"] == "10px"
            assert swatch_style["height"] == "10px"
            assert swatch_style["marginRight"] == "7px"


def test_only_cumulative_return_enables_touch_zoom():
    dashboard = importlib.import_module("app")
    family = dashboard.run_scenario_family(dashboard.default_request()).to_payload()
    overview = dashboard.overview_page("en", family)
    performance = dashboard.performance_page("pt-BR", family)
    allocation = dashboard.render_page("en", "allocation", family)
    risk = dashboard.render_page("pt-BR", "risk", family)

    assert len(components_by_class(overview, "interactive-plot")) == 1
    assert len(components_by_class(performance, "interactive-plot")) == 2
    assert len(components_by_class(allocation, "interactive-plot")) == 0
    assert len(components_by_class(risk, "interactive-plot")) == 4
    for wrapper in components_by_class(risk, "interactive-plot"):
        risk_bounds = json.loads(wrapper.to_plotly_json()["props"]["data-zoom-bounds"])
        assert risk_bounds["xKind"] == "category"
        assert risk_bounds["xMinSpan"] == 1

    for rendered, expected_label in ((overview, "Reset zoom"), (performance, "Redefinir zoom")):
        wrapper = components_by_class(rendered, "interactive-plot")[0]
        props = wrapper.to_plotly_json()["props"]
        bounds = json.loads(props["data-zoom-bounds"])
        assert props["data-zoom-revision"] == family["family_id"]
        assert bounds["x"]["max"] > bounds["x"]["min"]
        assert bounds["y"]["max"] > bounds["y"]["min"]
        if bounds["xKind"] == "date":
            assert bounds["x"]["min"] > 1_500_000_000_000
        button = components_by_class(wrapper, "zoom-reset")[0]
        assert visible_text(button) == expected_label
        assert button.disabled is True
        graph_component = component_by_id(wrapper, props["data-chart-id"])
        assert graph_component.config["doubleClick"] == "reset"
        assert graph_component.config["scrollZoom"] is False
        assert graph_component.figure.layout.uirevision == family["family_id"]

    overview_wrapper = components_by_class(overview, "interactive-plot")[0]
    performance_wrapper = components_by_class(performance, "interactive-plot")[1]
    assert overview_wrapper.to_plotly_json()["props"]["data-touch-mode"] == "time-series"
    assert performance_wrapper.to_plotly_json()["props"]["data-touch-mode"] == "none"
    assert all(
        wrapper.to_plotly_json()["props"]["data-touch-mode"] == "none"
        for wrapper in components_by_class(risk, "interactive-plot")
    )


def test_language_change_keeps_the_same_touch_zoom_revision():
    dashboard = importlib.import_module("app")
    family = dashboard.run_scenario_family(dashboard.default_request()).to_payload()
    english = components_by_class(dashboard.overview_page("en", family), "interactive-plot")[0]
    portuguese = components_by_class(dashboard.overview_page("pt-BR", family), "interactive-plot")[0]
    assert english.to_plotly_json()["props"]["data-zoom-revision"] == portuguese.to_plotly_json()["props"][
        "data-zoom-revision"
    ]


def test_configuration_flow_and_localized_investment():
    dashboard=importlib.import_module("app")
    assert dashboard.lock_results(None)==(True,True,True)
    assert dashboard.lock_results({"amount":100000})==(False,False,False)
    assert dashboard.parse_amount("100.000,50","pt-BR")==100000.5
    assert dashboard.parse_amount("100,000.50","en")==100000.5
    for language in ["en","pt-BR"]:
        for invalid in ["", "0", "1e5", "1,00,000"]:
            assert dashboard.parse_amount(invalid,language) is None
    layout=dashboard.app_layout()
    identifiers={getattr(c,"id",None) for c in walk_components(layout)}
    assert "simulation-start" not in identifiers
    assert "executive-top" not in identifiers

def test_results_do_not_render_executive_conclusions():
    dashboard=importlib.import_module("app")
    family=dashboard.run_scenario_family(dashboard.default_request()).to_payload()
    for language in ["en","pt-BR"]:
        result=dashboard.render_page(language,"results",family)
        assert not components_by_class(result,"executive-summary")
        assert not components_by_class(result,"period-note")
        assert len(components_by_class(result,"kpi-matrix"))==1


def test_background_job_sessions_are_distinct_from_the_analytical_cache():
    dashboard=importlib.import_module("app")
    first=component_by_id(dashboard.app_layout(),"ui-session").data
    second=component_by_id(dashboard.app_layout(),"ui-session").data
    assert first != second
    assert first not in str(dashboard.default_request())


def test_export_buttons_do_not_download_when_mounted():
    from types import SimpleNamespace
    from unittest.mock import patch
    dashboard = importlib.import_module("app")
    with patch.object(dashboard, "ctx", SimpleNamespace(triggered_id="export-metrics")):
        assert dashboard.extra_download(None, None, None, None, None, None) is dashboard.no_update


def test_ui_defaults_are_separate_from_the_historical_reference():
    dashboard = importlib.import_module("app")
    layout = dashboard.app_layout()
    assert [component_by_id(layout, identifier).value for identifier in dashboard.LIMIT_IDS] == [50] * 7
    assert dashboard.default_request().asset_cap == 0.25
    for language in ("en", "pt-BR"):
        assert dashboard.translate_minima([0, 0, 0, 0, 0, 0, 4], language)[0] == ""
        assert "4%" in dashboard.translate_minima([0, 0, 0, 0, 0, 0, 4], language)[-1]
        assert not components_by_class(dashboard.executive.methods(language), "glossary")
