from portfolio_lab import data
from portfolio_lab.i18n import format_currency, format_number, format_percent, tr, validate_catalogs
from scripts.validate_locales import visible_literal_errors


def test_catalogs_are_complete_and_synchronized():
    assert validate_catalogs() == []
    assert visible_literal_errors() == []


def test_localized_number_formatting():
    assert format_percent(0.1234, "en") == "12.34%"
    assert format_percent(0.1234, "pt-BR") == "12,34%"
    assert format_number(603_630.08, "en") == "603,630.08"
    assert format_number(603_630.08, "pt-BR") == "603.630,08"
    assert format_currency(603_630.08, "en") == "BRL 603,630.08"
    assert format_currency(603_630.08, "pt-BR") == "R$ 603.630,08"


def test_expected_return_options_are_friendly_and_bilingual():
    for language in ("en", "pt-BR"):
        for mean_id in data.available_means():
            label = tr(language, f"mean.{mean_id}.label")
            assert label
            assert label != mean_id


def test_cost_explanation_defines_basis_points_and_transaction_base():
    assert "100 bps" in tr("en", "help.cost")
    assert "100 bps" in tr("pt-BR", "help.cost")


def test_plain_language_risk_definitions_are_bilingual():
    for language in ("en", "pt-BR"):
        assert tr(language, "help.drawdown")
        assert tr(language, "help.risk_volatility")
