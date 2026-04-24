"""
TradeOracle — Flask Backend
REST API for stock data, ML predictions, trending stocks,
multi-timeframe analysis, and paper trading.
"""

from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
from ml_engine import StockPredictor
from data_provider import fetch_history, fetch_info
import traceback
import numpy as np
import pandas as pd

app = Flask(__name__)
CORS(app)

predictor = StockPredictor()

# Trending tickers
TRENDING_TICKERS = ["AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "NVDA", "META", "NFLX"]


# ------------------------------------------------------------------ #
#  Pages
# ------------------------------------------------------------------ #


@app.route("/")
def index():
    """Serve the main dashboard."""
    return render_template("index.html")


# ------------------------------------------------------------------ #
#  API Endpoints
# ------------------------------------------------------------------ #


@app.route("/api/stock/<ticker>")
def get_stock(ticker: str):
    """Return stock info + recent history."""
    try:
        ticker = ticker.upper().strip()
        info = predictor.get_stock_info(ticker)
        df = predictor.fetch_data(ticker, period="3mo")

        history = []
        for date, row in df.iterrows():
            history.append(
                {
                    "date": date.strftime("%Y-%m-%d"),
                    "open": round(float(row["Open"]), 2),
                    "high": round(float(row["High"]), 2),
                    "low": round(float(row["Low"]), 2),
                    "close": round(float(row["Close"]), 2),
                    "volume": int(row["Volume"]),
                }
            )

        current_price = round(float(df["Close"].iloc[-1]), 2)
        prev_close = round(float(df["Close"].iloc[-2]), 2) if len(df) > 1 else current_price

        return jsonify(
            {
                "success": True,
                "info": info,
                "history": history,
                "current_price": current_price,
                "previous_close": prev_close,
                "price_change": round(current_price - prev_close, 2),
                "price_change_pct": round(
                    ((current_price - prev_close) / prev_close) * 100, 2
                ) if prev_close else 0,
            }
        )
    except Exception as e:
        traceback.print_exc()
        return jsonify({"success": False, "error": str(e)}), 400


@app.route("/api/predict/<ticker>")
def predict_stock(ticker: str):
    """Run ML prediction pipeline and return forecast."""
    try:
        ticker = ticker.upper().strip()
        days = request.args.get("days", 7, type=int)
        days = min(max(days, 1), 30)  # clamp 1-30

        result = predictor.train_and_predict(ticker, forecast_days=days)
        response = {
            "success": True,
            "current_price": result.get("current_price"),
            "previous_close": result.get("previous_close"),
            "price_change": result.get("price_change"),
            "price_change_pct": result.get("price_change_pct"),
            "predictions": result.get("predictions", []),
            "historical": result.get("historical", []),
            "indicators": result.get("indicators", {}),
            "model_metrics": result.get("model_metrics", {}),
        }
        return jsonify(response)
    except Exception as e:
        traceback.print_exc()
        return jsonify({"success": False, "error": str(e)}), 400


@app.route("/api/timeframe/<ticker>")
def get_timeframe(ticker: str):
    """Return OHLCV data for a specific timeframe."""
    try:
        ticker = ticker.upper().strip()
        tf = request.args.get("tf", "3mo")
        valid_tfs = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y"]
        if tf not in valid_tfs:
            tf = "3mo"

        df = fetch_history(ticker, period=tf)
        history = []
        for date, row in df.iterrows():
            history.append({
                "date": date.strftime("%Y-%m-%d %H:%M" if tf in ("1d", "5d") else "%Y-%m-%d"),
                "open": round(float(row["Open"]), 2),
                "high": round(float(row["High"]), 2),
                "low": round(float(row["Low"]), 2),
                "close": round(float(row["Close"]), 2),
                "volume": int(row["Volume"]),
            })

        # Compute basic indicators on this timeframe
        close = df["Close"]
        indicators = {}
        if len(close) >= 20:
            indicators["sma_20"] = round(float(close.rolling(20).mean().iloc[-1]), 2)
        if len(close) >= 50:
            indicators["sma_50"] = round(float(close.rolling(50).mean().iloc[-1]), 2)
        if len(close) >= 14:
            delta = close.diff()
            gain = delta.where(delta > 0, 0.0).rolling(14).mean()
            loss = (-delta.where(delta < 0, 0.0)).rolling(14).mean()
            rs = gain / (loss + 1e-10)
            rsi = 100 - (100 / (1 + rs))
            indicators["rsi_14"] = round(float(rsi.iloc[-1]), 2)
        if len(close) >= 26:
            ema12 = close.ewm(span=12).mean()
            ema26 = close.ewm(span=26).mean()
            macd = ema12 - ema26
            signal = macd.ewm(span=9).mean()
            indicators["macd"] = round(float(macd.iloc[-1]), 4)
            indicators["macd_signal"] = round(float(signal.iloc[-1]), 4)
        if len(close) >= 10:
            indicators["volatility"] = round(float(close.pct_change().rolling(10).std().iloc[-1]), 4)

        current_price = round(float(df["Close"].iloc[-1]), 2)
        prev_close = round(float(df["Close"].iloc[-2]), 2) if len(df) > 1 else current_price
        change = round(current_price - prev_close, 2)
        change_pct = round((change / prev_close) * 100, 2) if prev_close else 0

        # Performance stats for this timeframe
        first_close = float(df["Close"].iloc[0])
        period_return = round(((current_price - first_close) / first_close) * 100, 2)
        high_val = round(float(df["High"].max()), 2)
        low_val = round(float(df["Low"].min()), 2)
        avg_volume = int(df["Volume"].mean()) if "Volume" in df.columns else 0

        return jsonify({
            "success": True,
            "timeframe": tf,
            "history": history,
            "current_price": current_price,
            "price_change": change,
            "price_change_pct": change_pct,
            "indicators": indicators,
            "stats": {
                "period_return": period_return,
                "period_high": high_val,
                "period_low": low_val,
                "avg_volume": avg_volume,
                "data_points": len(df),
            },
        })
    except Exception as e:
        traceback.print_exc()
        return jsonify({"success": False, "error": str(e)}), 400


@app.route("/api/trending")
def trending():
    """Return a snapshot of trending stocks."""
    stocks = []
    for t in TRENDING_TICKERS:
        try:
            hist = fetch_history(t, period="5d")
            if hist.empty:
                continue
            current = round(float(hist["Close"].iloc[-1]), 2)
            prev = round(float(hist["Close"].iloc[-2]), 2) if len(hist) > 1 else current
            change = round(current - prev, 2)
            change_pct = round((change / prev) * 100, 2) if prev else 0

            info = fetch_info(t)
            stocks.append(
                {
                    "symbol": t,
                    "name": info.get("shortName", t),
                    "price": current,
                    "change": change,
                    "change_pct": change_pct,
                }
            )
        except Exception as e:
            print(f"Error fetching {t}: {e}")
            continue

    return jsonify({"success": True, "stocks": stocks})


# ------------------------------------------------------------------ #
#  Price Validation — cross-check against live source
# ------------------------------------------------------------------ #

import requests as _requests
import logging

_price_logger = logging.getLogger("price_validation")
_price_logger.setLevel(logging.INFO)
if not _price_logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("[%(asctime)s] %(levelname)s %(message)s"))
    _price_logger.addHandler(_handler)


def _fetch_live_price_google(ticker: str) -> float | None:
    """
    Fetch a live price from Google Finance as a secondary validation source.
    Falls back to Yahoo v8 chart API with cache bypass.
    """
    # Attempt 1: Google Finance (public page scrape — lightweight)
    try:
        url = f"https://www.google.com/finance/quote/{ticker}:NASDAQ"
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0"}
        resp = _requests.get(url, headers=headers, timeout=8)
        if resp.status_code == 200:
            # Google Finance embeds the price in a data attribute
            import re
            match = re.search(r'data-last-price="([\d.]+)"', resp.text)
            if match:
                return float(match.group(1))
            # Try NYSE if NASDAQ failed
            url2 = f"https://www.google.com/finance/quote/{ticker}:NYSE"
            resp2 = _requests.get(url2, headers=headers, timeout=8)
            if resp2.status_code == 200:
                match2 = re.search(r'data-last-price="([\d.]+)"', resp2.text)
                if match2:
                    return float(match2.group(1))
    except Exception as e:
        _price_logger.warning(f"Google Finance fetch failed for {ticker}: {e}")

    # Attempt 2: Yahoo v8 chart API (fresh, no cache)
    try:
        sess = _requests.Session()
        sess.headers.update({"User-Agent": headers["User-Agent"]})
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
        resp = sess.get(url, params={"range": "1d", "interval": "1m"}, timeout=10)
        data = resp.json()
        chart = data.get("chart", {}).get("result", [])
        if chart:
            meta = chart[0].get("meta", {})
            price = meta.get("regularMarketPrice")
            if price:
                return float(price)
    except Exception as e:
        _price_logger.warning(f"Yahoo fallback failed for {ticker}: {e}")

    return None


@app.route("/api/validate-price/<ticker>")
def validate_price(ticker: str):
    """
    Cross-check displayed price against a live secondary source.
    Returns the validated price + discrepancy info.
    """
    try:
        ticker = ticker.upper().strip()
        displayed_price = request.args.get("price", type=float)

        live_price = _fetch_live_price_google(ticker)

        if live_price is None:
            return jsonify({
                "success": False,
                "error": "Could not fetch live price for validation"
            }), 503

        discrepancy = 0.0
        discrepancy_pct = 0.0
        is_valid = True

        if displayed_price:
            discrepancy = round(abs(live_price - displayed_price), 2)
            discrepancy_pct = round((discrepancy / displayed_price) * 100, 3)
            # Flag if more than 1% off
            is_valid = discrepancy_pct < 1.0

            if not is_valid:
                _price_logger.warning(
                    f"PRICE DISCREPANCY {ticker}: displayed=${displayed_price}, "
                    f"live=${live_price}, diff={discrepancy_pct}%"
                )
            else:
                _price_logger.info(f"Price validated {ticker}: ${live_price} (diff={discrepancy_pct}%)")

        return jsonify({
            "success": True,
            "ticker": ticker,
            "live_price": round(live_price, 2),
            "displayed_price": displayed_price,
            "discrepancy": discrepancy,
            "discrepancy_pct": discrepancy_pct,
            "is_valid": is_valid,
        })
    except Exception as e:
        traceback.print_exc()
        return jsonify({"success": False, "error": str(e)}), 400


# ------------------------------------------------------------------ #
#  Run
# ------------------------------------------------------------------ #

if __name__ == "__main__":
    print("\n[*] TradeOracle is running!")
    print("[>] Open http://localhost:5000 in your browser\n")
    app.run(debug=True, host="0.0.0.0", port=5000)
