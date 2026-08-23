from portfolio_lab import data
from portfolio_lab.figures import class_allocation_figure, performance_scatter, risk_figure, wealth_figure
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family


def test_main_chart_has_four_solid_methods_and_two_dashed_benchmarks():
    family = run_scenario_family(ScenarioRequest())
    daily = {model: result.daily for model, result in family.results.items()}
    figure = wealth_figure(daily, "en")

    assert len(figure.data) == 6
    assert [trace.name for trace in figure.data] == [*data.PRIMARY_MODELS, "CDI", "IPCA+6%"]
    assert all(trace.line.dash == "solid" for trace in figure.data[:4])
    assert all(trace.line.dash != "solid" for trace in figure.data[4:])
    assert not {"BOVA11", "Official baseline", "Original scenario"}.intersection(trace.name for trace in figure.data)
    assert all(float(trace.y[0]) == 0 for trace in figure.data)
    assert figure.layout.yaxis.tickformat == ".0%"
    assert figure.layout.yaxis.hoverformat == ".2%"
    assert figure.layout.hovermode == "x unified"
    assert figure.layout.hoverdistance == -1
    assert figure.layout.xaxis.showspikes is True
    assert figure.layout.xaxis.spikemode == "across"
    assert figure.layout.xaxis.spikesnap == "hovered data"
    assert all(list(trace.x) == list(figure.data[0].x) for trace in figure.data)


def test_performance_scatter_contains_only_the_four_current_methods():
    family = run_scenario_family(ScenarioRequest())
    metrics = {model: result.metrics for model, result in family.results.items()}
    figure = performance_scatter(metrics, "en")

    assert len(figure.data) == 4
    assert [trace.name for trace in figure.data] == list(data.PRIMARY_MODELS)
    assert all("official" not in trace.name.lower() for trace in figure.data)


def test_allocation_donut_totals_one_and_has_no_reference_scenario():
    family = run_scenario_family(ScenarioRequest())
    for model, result in family.results.items():
        figure = class_allocation_figure(result.weights, model, "en")
        assert len(figure.data) == 1
        assert figure.data[0].type == "pie"
        assert figure.data[0].hole > 0
        assert abs(sum(figure.data[0].values) - 1) < 1e-7
        assert figure.layout.showlegend is False
        assert "official" not in str(figure.to_plotly_json()).lower()


def test_risk_figure_has_predicted_and_realized_series_only():
    family = run_scenario_family(ScenarioRequest())
    for model, result in family.results.items():
        figure = risk_figure(result.risk, model, "en")

        assert len(figure.data) == 2
        assert [trace.name for trace in figure.data] == ["Predicted volatility", "Realized volatility"]
        assert figure.layout.showlegend is False
