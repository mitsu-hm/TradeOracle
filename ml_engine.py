"""
ML Engine for Stock Price Prediction
Uses ensemble of Random Forest + Linear Regression with technical indicators
"""

import numpy as np
import pandas as pd
import yfinance as yf
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import r2_score, mean_absolute_error
from datetime import datetime, timedelta
import warnings

warnings.filterwarnings("ignore")


class StockPredictor:
    """Ensemble ML model for stock price prediction."""

    def __init__(self):
        self.rf_model = RandomForestRegressor(
            n_estimators=200,
            max_depth=15,
            min_samples_split=5,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1,
        )
        self.lr_model = LinearRegression()
        self.scaler = StandardScaler()
        self.is_trained = False

    # ------------------------------------------------------------------ #
    #  Technical Indicators
    # ------------------------------------------------------------------ #

    @staticmethod
    def _compute_sma(series: pd.Series, window: int) -> pd.Series:
        return series.rolling(window=window).mean()

    @staticmethod
    def _compute_ema(series: pd.Series, span: int) -> pd.Series:
        return series.ewm(span=span, adjust=False).mean()

    @staticmethod
    def _compute_rsi(series: pd.Series, period: int = 14) -> pd.Series:
        delta = series.diff()
        gain = delta.where(delta > 0, 0.0).rolling(window=period).mean()
        loss = (-delta.where(delta < 0, 0.0)).rolling(window=period).mean()
        rs = gain / (loss + 1e-10)
        return 100 - (100 / (1 + rs))

    @staticmethod
    def _compute_macd(series: pd.Series) -> tuple:
        ema12 = series.ewm(span=12, adjust=False).mean()
        ema26 = series.ewm(span=26, adjust=False).mean()
        macd_line = ema12 - ema26
        signal_line = macd_line.ewm(span=9, adjust=False).mean()
        histogram = macd_line - signal_line
        return macd_line, signal_line, histogram

    @staticmethod
    def _compute_bollinger_bands(series: pd.Series, window: int = 20):
        sma = series.rolling(window=window).mean()
        std = series.rolling(window=window).std()
        upper = sma + 2 * std
        lower = sma - 2 * std
        return upper, lower

    # ------------------------------------------------------------------ #
    #  Feature Engineering
    # ------------------------------------------------------------------ #

    def _engineer_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """Build feature matrix from OHLCV data."""
        feat = pd.DataFrame(index=df.index)

        close = df["Close"]

        # Price-based
        feat["close"] = close
        feat["open"] = df["Open"]
        feat["high"] = df["High"]
        feat["low"] = df["Low"]
        feat["volume"] = df["Volume"]

        # Moving averages
        feat["sma_5"] = self._compute_sma(close, 5)
        feat["sma_10"] = self._compute_sma(close, 10)
        feat["sma_20"] = self._compute_sma(close, 20)
        feat["sma_50"] = self._compute_sma(close, 50)
        feat["ema_12"] = self._compute_ema(close, 12)
        feat["ema_26"] = self._compute_ema(close, 26)

        # Returns & momentum
        feat["daily_return"] = close.pct_change()
        feat["return_3d"] = close.pct_change(3)
        feat["return_5d"] = close.pct_change(5)
        feat["return_10d"] = close.pct_change(10)

        # Volatility
        feat["volatility_10"] = close.pct_change().rolling(10).std()
        feat["volatility_20"] = close.pct_change().rolling(20).std()

        # RSI
        feat["rsi_14"] = self._compute_rsi(close, 14)

        # MACD
        macd_line, signal_line, histogram = self._compute_macd(close)
        feat["macd"] = macd_line
        feat["macd_signal"] = signal_line
        feat["macd_hist"] = histogram

        # Bollinger Bands
        bb_upper, bb_lower = self._compute_bollinger_bands(close)
        feat["bb_upper"] = bb_upper
        feat["bb_lower"] = bb_lower
        feat["bb_width"] = bb_upper - bb_lower

        # Lag features
        for lag in [1, 2, 3, 5, 7]:
            feat[f"lag_{lag}"] = close.shift(lag)

        # Price ratios
        feat["close_to_sma20"] = close / (feat["sma_20"] + 1e-10)
        feat["close_to_sma50"] = close / (feat["sma_50"] + 1e-10)
        feat["high_low_range"] = df["High"] - df["Low"]
        feat["close_open_diff"] = close - df["Open"]

        # Day of week / month
        feat["day_of_week"] = df.index.dayofweek
        feat["month"] = df.index.month

        return feat

    # ------------------------------------------------------------------ #
    #  Data Fetching
    # ------------------------------------------------------------------ #

    def fetch_data(self, ticker: str, period: str = "2y") -> pd.DataFrame:
        """Download historical data from Yahoo Finance."""
        stock = yf.Ticker(ticker)
        df = stock.history(period=period)
        if df.empty:
            raise ValueError(f"No data found for ticker '{ticker}'")
        return df

    def get_stock_info(self, ticker: str) -> dict:
        """Return metadata / fundamentals for the ticker."""
        stock = yf.Ticker(ticker)
        info = stock.info
        return {
            "name": info.get("shortName", ticker),
            "symbol": ticker.upper(),
            "currency": info.get("currency", "USD"),
            "market_cap": info.get("marketCap"),
            "pe_ratio": info.get("trailingPE"),
            "eps": info.get("trailingEps"),
            "dividend_yield": info.get("dividendYield"),
            "week_52_high": info.get("fiftyTwoWeekHigh"),
            "week_52_low": info.get("fiftyTwoWeekLow"),
            "avg_volume": info.get("averageVolume"),
            "sector": info.get("sector", "N/A"),
            "industry": info.get("industry", "N/A"),
            "description": info.get("longBusinessSummary", ""),
        }

    # ------------------------------------------------------------------ #
    #  Training & Prediction
    # ------------------------------------------------------------------ #

    def train_and_predict(self, ticker: str, forecast_days: int = 7) -> dict:
        """Full pipeline: fetch → features → train → predict."""
        # 1. Fetch
        df = self.fetch_data(ticker)

        # 2. Features
        features = self._engineer_features(df)
        features = features.dropna()

        if len(features) < 60:
            raise ValueError("Not enough data to train a reliable model")

        # Target: next-day close
        features["target"] = features["close"].shift(-1)
        features = features.dropna()

        feature_cols = [c for c in features.columns if c != "target"]
        X = features[feature_cols].values
        y = features["target"].values

        # 3. Train / test split (chronological)
        split = int(len(X) * 0.8)
        X_train, X_test = X[:split], X[split:]
        y_train, y_test = y[:split], y[split:]

        # 4. Scale
        self.scaler.fit(X_train)
        X_train_s = self.scaler.transform(X_train)
        X_test_s = self.scaler.transform(X_test)

        # 5. Train
        self.rf_model.fit(X_train_s, y_train)
        self.lr_model.fit(X_train_s, y_train)

        # 6. Evaluate on test set
        rf_pred = self.rf_model.predict(X_test_s)
        lr_pred = self.lr_model.predict(X_test_s)
        ensemble_pred = 0.6 * rf_pred + 0.4 * lr_pred

        r2 = float(r2_score(y_test, ensemble_pred))
        mae = float(mean_absolute_error(y_test, ensemble_pred))
        accuracy_pct = max(0, min(100, r2 * 100))

        # 7. Forecast future days iteratively
        last_row = features[feature_cols].iloc[-1:].values.copy()
        predictions = []
        last_close = float(df["Close"].iloc[-1])

        for day in range(1, forecast_days + 1):
            row_scaled = self.scaler.transform(last_row)
            rf_p = self.rf_model.predict(row_scaled)[0]
            lr_p = self.lr_model.predict(row_scaled)[0]
            pred = 0.6 * rf_p + 0.4 * lr_p

            future_date = datetime.now() + timedelta(days=day)
            # Skip weekends
            while future_date.weekday() >= 5:
                future_date += timedelta(days=1)

            predictions.append(
                {
                    "date": future_date.strftime("%Y-%m-%d"),
                    "predicted_price": round(float(pred), 2),
                    "change_pct": round(
                        ((float(pred) - last_close) / last_close) * 100, 2
                    ),
                }
            )
            # Shift close in last_row for next iteration
            last_row[0][0] = pred  # update close
            last_close_for_iter = pred

        # 8. Historical data for chart
        hist_data = []
        chart_df = df.tail(90)
        for date, row in chart_df.iterrows():
            hist_data.append(
                {
                    "date": date.strftime("%Y-%m-%d"),
                    "open": round(float(row["Open"]), 2),
                    "high": round(float(row["High"]), 2),
                    "low": round(float(row["Low"]), 2),
                    "close": round(float(row["Close"]), 2),
                    "volume": int(row["Volume"]),
                }
            )

        # 9. Technical indicators (latest values)
        latest = features.iloc[-1]
        indicators = {
            "sma_20": round(float(latest.get("sma_20", 0)), 2),
            "sma_50": round(float(latest.get("sma_50", 0)), 2),
            "rsi_14": round(float(latest.get("rsi_14", 0)), 2),
            "macd": round(float(latest.get("macd", 0)), 4),
            "macd_signal": round(float(latest.get("macd_signal", 0)), 4),
            "volatility": round(float(latest.get("volatility_20", 0)), 4),
        }

        current_price = round(float(df["Close"].iloc[-1]), 2)
        prev_close = round(float(df["Close"].iloc[-2]), 2)
        price_change = round(current_price - prev_close, 2)
        price_change_pct = round((price_change / prev_close) * 100, 2)

        self.is_trained = True

        return {
            "current_price": current_price,
            "previous_close": prev_close,
            "price_change": price_change,
            "price_change_pct": price_change_pct,
            "predictions": predictions,
            "historical": hist_data,
            "indicators": indicators,
            "model_metrics": {
                "r2_score": round(r2, 4),
                "mae": round(mae, 2),
                "accuracy_pct": round(accuracy_pct, 1),
                "training_samples": split,
                "test_samples": len(X_test),
            },
        }


# Quick test
if __name__ == "__main__":
    predictor = StockPredictor()
    result = predictor.train_and_predict("AAPL")
    print(f"Current Price: ${result['current_price']}")
    print(f"Model R²: {result['model_metrics']['r2_score']}")
    print("\n7-Day Forecast:")
    for p in result["predictions"]:
        print(f"  {p['date']}: ${p['predicted_price']} ({p['change_pct']:+.2f}%)")
