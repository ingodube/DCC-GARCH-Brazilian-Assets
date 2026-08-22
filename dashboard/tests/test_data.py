import numpy as np

from portfolio_lab import data


def test_official_artifacts_have_expected_scope():
    assert len(data.assets()) == 41
    assert len(data.simple_returns()) == 249
    assert data.validation()["status"].eq("OK").all()


def test_covariance_reconstruction_is_symmetric_and_finite():
    matrix = data.covariance("Estatico", "2025-01-02", "DCC-GARCH")
    assert matrix.shape == (41, 41)
    assert np.isfinite(matrix).all()
    assert np.allclose(matrix, matrix.T)
    assert np.linalg.eigvalsh(matrix).min() > 0
