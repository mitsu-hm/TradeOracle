"""
TradeOracle — Flask Backend
REST API for stock data, ML predictions, and trending stocks.
"""

from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
from ml_engine import StockPredictor
from data_provider import fetch_history, fetch_info
import traceback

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
