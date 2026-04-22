# TradeOracle — Production Deployment Checklist

## Files Created

✓ **Dockerfile** - Multi-layer, slim Python 3.11, gunicorn, non-root user
✓ **.dockerignore** - Excludes build artifacts, venv, git
✓ **docker-compose.yml** - 4-worker config, health checks, port mapping
✓ **requirements.txt** - Pinned versions (Flask 3.0, scikit-learn 1.3.2, etc.)
✓ **wsgi.py** - WSGI entry point for gunicorn
✓ **DEPLOYMENT.md** - Complete deployment instructions

## Key Features

- **Slim base image**: python:3.11-slim (112MB vs 880MB full image)
- **Production server**: Gunicorn 4 workers (no Flask dev server)
- **Security**: Non-root user (appuser:1000)
- **Health checks**: Docker health check endpoint
- **Port flexibility**: Dynamic via env variable (default 5000)
- **Build time**: ~2-3 min (cached after first build)
- **Image size**: ~500MB (with all deps)

## Quick Commands

```bash
# Local with docker-compose
docker-compose up -d

# Local manual build & run
docker build -t tradeoracle:latest .
docker run -p 5000:5000 tradeoracle:latest

# Push to Docker Hub (optional)
docker tag tradeoracle:latest your-username/tradeoracle:latest
docker push your-username/tradeoracle:latest

# Deploy to Render.com
1. Push to GitHub
2. Connect repo to Render
3. Render auto-deploys on push
```

## Environment Variables (Optional)

- `FLASK_ENV` → "production" (recommended)
- `PORT` → Default 5000 (set by deployment platform)
- `WORKERS` → Gunicorn workers (default 4)

## Testing Endpoints

```bash
# Trending stocks
curl http://localhost:5000/api/trending

# Stock info
curl http://localhost:5000/api/stock/AAPL

# Prediction (7 days default)
curl http://localhost:5000/api/predict/AAPL?days=7
```

## Notes

- yfinance requires network access (fetch live data)
- scikit-learn CPU usage scales with workers
- For high traffic: increase workers, use load balancer
- Recommended: 4-8 workers per 4 CPU cores
- Memory: ~250MB per worker (watch with high traffic)
