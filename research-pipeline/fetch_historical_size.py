"""Coleta medidas de tamanho conhecidas antes do backtest de 2025.

O arquivo usa a ultima observacao de acoes/cotas em circulacao e o ultimo
fechamento nao ajustado disponiveis ate 31/12/2024. A saida e consumida pelo
prior Black-Litterman e evita empregar capitalizacoes observadas depois do
inicio do teste.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pandas as pd
import yfinance as yf


TICKERS = [
    "VALE3.SA", "ITUB3.SA", "BTLG11.SA", "KNCR11.SA", "CMIG4.SA",
    "BRCO11.SA", "LREN3.SA", "MGLU3.SA", "IMAB11.SA", "IRFM11.SA",
    "JBSS32.SA", "ABEV3.SA", "MBRF3.SA", "RENT3.SA", "BOVA11.SA",
    "BBAS3.SA", "BBDC3.SA", "PETR3.SA", "AXIA3.SA", "ABCB4.SA",
    "WEGE3.SA", "SUZB3.SA", "GGBR4.SA", "RADL3.SA", "VIVT3.SA",
    "EQTL3.SA", "HGLG11.SA", "KNRI11.SA", "HGRU11.SA", "MXRF11.SA",
    "B3SA3.SA", "BPAC11.SA", "BBSE3.SA", "PRIO3.SA", "TOTS3.SA",
    "SBSP3.SA", "EMBJ3.SA", "VBBR3.SA", "IB5M11.SA",
]

HISTORICAL_SHARE_TICKER = {
    "JBSS32.SA": "JBSS3.SA",
    "MBRF3.SA": "BRFS3.SA",
    "AXIA3.SA": "ELET3.SA",
    "EMBJ3.SA": "EMBR3.SA",
}


def last_finite(series: pd.Series, cutoff: pd.Timestamp):
    if series is None or len(series) == 0:
        return None, None
    clean = series.dropna()
    clean.index = pd.to_datetime(clean.index, utc=True).tz_convert(None)
    clean = clean[clean.index <= cutoff]
    if clean.empty:
        return None, None
    return clean.index[-1].date().isoformat(), float(clean.iloc[-1])


def collect_one(ticker: str, cutoff: pd.Timestamp) -> dict:
    instrument = yf.Ticker(ticker)
    history = instrument.history(
        start="2024-11-01", end="2025-01-03", auto_adjust=False,
        actions=False,
    )
    close_date, close = last_finite(history.get("Close"), cutoff)
    share_ticker = HISTORICAL_SHARE_TICKER.get(ticker, ticker)
    try:
        shares = yf.Ticker(share_ticker).get_shares_full(
            start="2024-01-01", end="2025-01-03"
        )
    except Exception:
        shares = None
    shares_date, shares_value = last_finite(shares, cutoff)
    market_cap = None
    if close is not None and shares_value is not None and shares_value > 0:
        market_cap = close * shares_value
    return {
        "effective_ticker": ticker,
        "cutoff_date": cutoff.date().isoformat(),
        "close_date": close_date,
        "close_brl": close,
        "shares_date": shares_date,
        "shares_outstanding": shares_value,
        "market_cap_brl": market_cap,
        "historical_share_ticker": share_ticker,
        "source": "Yahoo Finance historical shares and unadjusted close",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    cutoff = pd.Timestamp("2024-12-31 23:59:59")
    rows_by_ticker = {}
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = {executor.submit(collect_one, ticker, cutoff): ticker for ticker in TICKERS}
        for position, future in enumerate(as_completed(futures), start=1):
            ticker = futures[future]
            print(f"Tamanho {position:02d}/{len(TICKERS):02d}: {ticker}", flush=True)
            try:
                rows_by_ticker[ticker] = future.result()
            except Exception as exc:
                rows_by_ticker[ticker] = {
                    "effective_ticker": ticker,
                    "cutoff_date": cutoff.date().isoformat(),
                    "close_date": None,
                    "close_brl": None,
                    "shares_date": None,
                    "shares_outstanding": None,
                    "market_cap_brl": None,
                    "historical_share_ticker": HISTORICAL_SHARE_TICKER.get(ticker, ticker),
                    "source": f"Yahoo Finance error: {exc}",
                }
    rows = [rows_by_ticker[ticker] for ticker in TICKERS]
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(rows).to_csv(output, index=False, encoding="utf-8")


if __name__ == "__main__":
    main()
