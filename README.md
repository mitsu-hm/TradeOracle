<p align="center">
  <img src="static/img/banner.png" alt="TradeOracle Banner" width="100%" />
</p>

<h1 align="center">TradeOracle</h1>

<p align="center">
  <strong>AI-Powered Stock Price Prediction &amp; Paper Trading Platform</strong>
</p>

<p align="center">
  <a href="#features"><img src="https://img.shields.io/badge/Features-7-00d4ff?style=for-the-badge" alt="Features" /></a>
  <a href="#tech-stack"><img src="https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python" /></a>
  <a href="#tech-stack"><img src="https://img.shields.io/badge/Flask-3.0-000000?style=for-the-badge&logo=flask&logoColor=white" alt="Flask" /></a>
  <a href="#tech-stack"><img src="https://img.shields.io/badge/Chart.js-4.0-FF6384?style=for-the-badge&logo=chartdotjs&logoColor=white" alt="Chart.js" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" alt="License" /></a>
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> •
  <a href="#features">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#api-reference">API Reference</a> •
  <a href="#deployment">Deployment</a> •
  <a href="#contributing">Contributing</a>
</p>

---

## Overview

**TradeOracle** is a full-stack, ML-driven stock analysis platform that combines real-time market data, ensemble machine learning predictions, interactive charting with annotations, and a paper trading simulator — all in a single, beautifully crafted web application.

Built for traders, students, and developers who want to explore quantitative finance without risking real capital.

> ⚠️ **Disclaimer**: This is an educational tool. Predictions are not financial advice. Paper trading uses simulated funds only.

---

## Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/mitsu-hm/TradeOracle.git
cd TradeOracle

# 2. Create a virtual environment
python -m venv .venv
.venv\Scripts\activate        # Windows
# source .venv/bin/activate   # macOS/Linux

# 3. Install dependencies
pip install -r requirements.txt

# 4. Launch the application
python app.py
```

Open **http://localhost:5000** in your browser. That's it.

---

## Features

### 🤖 ML Price Predictions
Dual-model ensemble (Random Forest + Linear Regression) trained on 60+ engineered features including SMA, EMA, RSI, MACD, Bollinger Bands, and lagged price windows. Generates a **7-day forward price forecast** with model accuracy metrics (R², MAE).

### 📊 Multi-Timeframe Analysis
Switch between **6 timeframes** (1D, 5D, 1M, 3M, 1Y, 2Y) with dynamic chart re-rendering and recalculated technical indicators per period. Each view includes period return, high/low, average volume, and data point count.

### 💰 Paper Trading Engine
Simulated trading with **$100,000 virtual capital**:
- Buy/sell at live market prices
- Real-time P&L tracking across holdings
- Full trade history with timestamps
- Portfolio persistence via `localStorage`
- **2-second cooldown protection** against accidental duplicate purchases
- **Live price validation** against Google Finance before trade execution

### 📐 Chart Annotations & Line Drawing
Interactive annotation system directly on the price chart:
- **Point Annotations**: Click to add notes, flags, or alerts at any price point
- **Trend Lines**: Two-click drawable trend lines (cyan)
- **Support Lines**: Dashed green lines for support levels
- **Resistance Lines**: Dashed red lines for resistance levels
- All annotations persist in `localStorage` and survive page reload

### 🌗 Light/Dark Mode
Premium theme toggle with smooth CSS transitions and `localStorage` persistence. Chart grid/tick colors dynamically update to match the active theme.

### 📈 Real-Time Market Data
Live stock data via a custom Yahoo Finance v8 API scraper (`data_provider.py`) with:
- Price history (OHLCV)
- Company fundamentals (market cap, P/E, EPS, 52-week range)
- Trending stocks sidebar with real-time prices

### ✅ Price Validation
Backend endpoint cross-checks displayed prices against Google Finance and Yahoo v8 API. Flags discrepancies > 1% with server-side logging. Trades proceed with user confirmation if price drift is detected.

---

## Architecture

```
TradeOracle/
├── app.py                    # Flask REST API (routes, endpoints)
├── ml_engine.py              # ML pipeline (feature engineering, training, prediction)
├── data_provider.py          # Yahoo Finance v8 API scraper
├── wsgi.py                   # Gunicorn WSGI entry point
├── requirements.txt          # Python dependencies (pinned versions)
├── Dockerfile                # Production container (Python 3.11-slim)
├── docker-compose.yml        # Multi-worker orchestration
├── Procfile                  # Railway/Heroku deployment
│
├── static/
│   ├── css/
│   │   └── style.css         # Design system (1200+ lines, dark/light themes)
│   ├── js/
│   │   ├── app.js            # Core frontend (chart, predictions, navigation)
│   │   ├── paper-trading.js  # Paper trading engine + cooldown + validation
│   │   ├── timeframe.js      # Multi-timeframe switching
│   │   └── annotations.js    # Annotations + line drawing + Chart.js plugin
│   └── img/
│       ├── logo.png
│       └── banner.png
│
└── templates/
    └── index.html            # Single-page application template
```

### Data Flow

```mermaid
graph LR
    A[User Input] --> B[Flask API]
    B --> C[data_provider.py]
    C --> D[Yahoo Finance v8]
    D --> C
    C --> E[ml_engine.py]
    E --> F[Feature Engineering<br/>60+ indicators]
    F --> G[Random Forest<br/>+ Linear Regression]
    G --> H[7-Day Forecast]
    H --> B
    B --> I[Frontend<br/>Chart.js + Vanilla JS]
    I --> J[localStorage<br/>Portfolio, Annotations, Theme]
```

### ML Pipeline

| Stage | Details |
|-------|---------|
| **Data** | 6 months OHLCV history via Yahoo v8 Chart API |
| **Features** | SMA (5, 10, 20, 50), EMA (12, 26), RSI-14, MACD, Bollinger Bands, price ratios, lagged returns, rolling volatility |
| **Models** | `RandomForestRegressor(n_estimators=200)` + `LinearRegression` (weighted ensemble) |
| **Target** | Next-day close price → iterated for 7-day forecast |
| **Metrics** | R² score, MAE, training sample count |
| **Sanitization** | Automatic ∞/NaN handling, feature clipping, StandardScaler normalization |

---

## API Reference

### `GET /api/predict/<ticker>`
Run the full ML pipeline and return predictions.

```json
{
  "success": true,
  "current_price": 273.43,
  "price_change": 2.15,
  "price_change_pct": 0.79,
  "predictions": [
    { "date": "2026-04-25", "predicted_price": 275.10, "change_pct": 0.61 }
  ],
  "historical": [ { "date": "2026-01-20", "close": 229.98 } ],
  "indicators": { "sma_20": 267.5, "rsi_14": 55.3, "macd": 1.24 },
  "model_metrics": { "r2_score": 0.987, "mae": 1.42, "training_samples": 85 }
}
```

### `GET /api/stock/<ticker>`
Fetch current price and company info.

### `GET /api/timeframe/<ticker>?tf=<period>`
Fetch OHLCV data + indicators for a specific timeframe.  
**Periods**: `1d`, `5d`, `1mo`, `3mo`, `1y`, `2y`

### `GET /api/validate-price/<ticker>?price=<displayed_price>`
Cross-check a displayed price against Google Finance / Yahoo live data.

```json
{
  "success": true,
  "live_price": 273.43,
  "displayed_price": 273.43,
  "discrepancy": 0.0,
  "discrepancy_pct": 0.0,
  "is_valid": true
}
```

### `GET /api/trending`
Returns top 8 trending stocks with real-time prices.

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Backend** | Python 3.11, Flask 3.0, Flask-CORS | REST API, server-side rendering |
| **ML** | scikit-learn 1.3.2, NumPy, Pandas | Ensemble prediction, feature engineering |
| **Data** | Yahoo Finance v8 API (custom scraper) | OHLCV history, company fundamentals |
| **Frontend** | Vanilla JS, Chart.js 4, Lucide Icons | SPA, interactive charts, responsive UI |
| **Styling** | Custom CSS (1200+ lines) | Glassmorphism, dark/light themes, animations |
| **Persistence** | localStorage | Portfolio, annotations, theme preference |
| **Production** | Gunicorn, Docker, Railway | Deployment, containerization |

---

## Deployment

### Railway (Recommended)

1. Push code to GitHub
2. Connect repo at [railway.app](https://railway.app)
3. Railway auto-detects the `Procfile` and deploys

### Docker

```bash
# Build & run
docker compose up --build -d

# Or manually
docker build -t tradeoracle .
docker run -p 5000:5000 tradeoracle
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `5000` | Server port |
| `WORKERS` | `4` | Gunicorn worker count |

---

## Design Philosophy

TradeOracle follows a **zero-dependency frontend** approach — no React, no Tailwind, no build step. The entire frontend is vanilla JS + CSS + Chart.js, which means:

- **Zero build time** — edit and refresh
- **~50KB total JS** — fast first paint
- **No node_modules** — clean repository
- **Full control** — every animation, every gradient, handcrafted

The backend prioritizes **resilience**: the custom Yahoo scraper (`data_provider.py`) bypasses standard library rate limits, ML predictions include robust NaN/infinity sanitization, and the paper trading system uses fail-open price validation.

---

## Project Status

- [x] ML price prediction engine (RF + LR ensemble)
- [x] Interactive Chart.js charting with zoom
- [x] Multi-timeframe analysis (1D → 2Y)
- [x] Paper trading with portfolio management
- [x] Purchase cooldown protection (2s configurable)
- [x] Real-time price validation (Google Finance + Yahoo)
- [x] Chart annotations (point notes + drawable lines)
- [x] Trend/support/resistance line drawing
- [x] Light/dark mode with persistence
- [x] Docker + Railway deployment ready
- [ ] WebSocket real-time price streaming
- [ ] Options chain analysis
- [ ] Backtesting engine
- [ ] Multi-user authentication

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  Built with ☕ and Python by <a href="https://github.com/mitsu-hm">@mitsu-hm</a>
</p>
