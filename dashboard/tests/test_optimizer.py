import numpy as np

from portfolio_lab import data
from portfolio_lab.optimizer import ScenarioRequest, run_scenario_family, validate_request


def test_default_scenario_matches_official_r_result():
    family = run_scenario_family(ScenarioRequest())
    assert tuple(family.results) == data.PRIMARY_MODELS
    for model, result in family.results.items():
        official = data.official_result(model, "Estatico", "BL_moderado_liquidez", "base")
        expected_weights = official["weights"].drop_duplicates("asset").set_index("asset")["target_weight"]
        actual_weights = result.weights.set_index("asset")["target_weight"]

        assert result.validation and all(result.validation.values())
        assert np.max(np.abs(actual_weights - expected_weights)) < 5e-6
        assert abs(result.metrics["cumulative_return_net"] - official["metrics"]["cumulative_return_net"]) < 2e-6
        assert abs(result.metrics["sharpe_cdi"] - official["metrics"]["sharpe_cdi"]) < 2e-5


def test_zero_class_cap_excludes_class_and_hash_is_presentation_independent():
    caps = dict(data.OFFICIAL_CLASS_CAPS)
    caps["Cripto"] = 0
    request = ScenarioRequest.create("DCC-GARCH", "Estatico", "BL_moderado_liquidez", "base", 0.25, caps)
    family = run_scenario_family(request)
    for result in family.results.values():
        crypto = result.weights.loc[result.weights["class"] == "Cripto", "target_weight"]
        assert np.allclose(crypto, 0, atol=1e-8)
        assert result.request.caps["Cripto"] == 0
        assert result.validation["class_caps_respected"]

    other_selection = ScenarioRequest.create("Markowitz", "Estatico", "BL_moderado_liquidez", "base", 0.25, caps)
    assert run_scenario_family(other_selection).family_id == family.family_id
    assert run_scenario_family(other_selection).selected_model == "Markowitz"


def test_infeasible_capacity_is_rejected_before_solver():
    request = ScenarioRequest.create(
        "DCC-GARCH",
        "Estatico",
        "BL_moderado_liquidez",
        "base",
        0.01,
        {class_name: 0.01 for class_name in data.CLASS_ORDER},
    )
    feasible, capacity = validate_request(request)
    assert not feasible
    assert capacity < 1
