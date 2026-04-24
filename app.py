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
#  Run
# ------------------------------------------------------------------ #

if __name__ == "__main__":
    print("\n[*] TradeOracle is running!")
    print("[>] Open http://localhost:5000 in your browser\n")
    app.run(debug=True, host="0.0.0.0", port=5000)
