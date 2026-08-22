from __future__ import annotations

import hashlib
import json
from pathlib import Path

import duckdb

from portfolio_lab.data import REPO_ROOT, RESULTS_DIR

SOURCE_FILES = (
    "universo_ativos.csv",
    "calendario_rebalanceamentos.csv",
    "cdi_teste.csv",
    "retornos_log_alinhados.csv",
    "covariancias_previstas.csv",
    "priors_black_litterman.csv",
    "diagnostico_retornos_esperados.csv",
    "metricas_carteiras.csv",
    "retornos_diarios_carteiras.csv",
    "pesos_alvo.csv",
    "risco_previsto_realizado.csv",
    "fronteiras_eficientes.csv",
    "testes_significancia_bootstrap.csv",
    "validacao_geral.csv",
    "bitcoin_preco_componentes.csv",
    "benchmarks_inflacao_diarios.csv",
)


def sql_path(path: Path) -> str:
    return path.resolve().as_posix().replace("'", "''")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> int:
    dashboard_dir = Path(__file__).resolve().parents[1]
    data_dir = dashboard_dir / "data"
    parquet_dir = data_dir / "parquet"
    parquet_dir.mkdir(parents=True, exist_ok=True)
    database_path = data_dir / "portfolio_lab.duckdb"
    manifest: dict[str, object] = {
        "source_directory": RESULTS_DIR.relative_to(REPO_ROOT).as_posix(),
        "files": {},
    }

    with duckdb.connect(str(database_path)) as connection:
        for filename in SOURCE_FILES:
            source = RESULTS_DIR / filename
            if not source.exists():
                raise FileNotFoundError(source)
            table = source.stem
            destination = parquet_dir / f"{table}.parquet"
            connection.execute(
                f"COPY (SELECT * FROM read_csv_auto('{sql_path(source)}', header=true, sample_size=-1)) "
                f"TO '{sql_path(destination)}' (FORMAT PARQUET, COMPRESSION ZSTD)"
            )
            connection.execute(
                f"CREATE OR REPLACE VIEW \"{table}\" AS SELECT * FROM read_parquet('{sql_path(destination)}')"
            )
            rows = connection.execute(f'SELECT count(*) FROM "{table}"').fetchone()[0]
            manifest["files"][filename] = {
                "sha256": sha256(source),
                "rows": rows,
                "parquet": destination.relative_to(dashboard_dir).as_posix(),
            }

    (data_dir / "source_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(f"Built {len(SOURCE_FILES)} Parquet tables and {database_path.name}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
