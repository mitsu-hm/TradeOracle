"""
Data Provider — Robust stock data fetching via Yahoo Finance v8 Chart API.

Completely bypasses yfinance (which is rate-limited/blocked) and hits the
Yahoo v8 chart endpoint directly with proper session handling and caching.
"""

import json
import time
import hashlib
from pathlib import Path

import numpy as np
import pandas as pd
import requests

# --------------- Configuration ------------------------------------------------

CACHE_DIR = Path(__file__).parent / ".cache"
CACHE_DIR.mkdir(exist_ok=True)

CACHE_TTL_HISTORY = 60 * 15   # 15 min for price history
CACHE_TTL_INFO = 60 * 60      # 1 hour for company info

MAX_RETRIES = 2
RETRY_DELAY = 1  # seconds

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/125.0.0.0 Safari/537.36"
)

# Well-known stock names for fallback when info API fails
KNOWN_STOCKS = {
    "AAPL": {"shortName": "Apple Inc.", "sector": "Technology", "industry": "Consumer Electronics"},
    "MSFT": {"shortName": "Microsoft Corporation", "sector": "Technology", "industry": "Software"},
    "GOOGL": {"shortName": "Alphabet Inc.", "sector": "Technology", "industry": "Internet Services"},
    "AMZN": {"shortName": "Amazon.com Inc.", "sector": "Consumer Cyclical", "industry": "E-Commerce"},
    "TSLA": {"shortName": "Tesla Inc.", "sector": "Consumer Cyclical", "industry": "Auto Manufacturers"},
    "NVDA": {"shortName": "NVIDIA Corporation", "sector": "Technology", "industry": "Semiconductors"},
    "META": {"shortName": "Meta Platforms Inc.", "sector": "Technology", "industry": "Social Media"},
    "NFLX": {"shortName": "Netflix Inc.", "sector": "Communication Services", "industry": "Entertainment"},
    "JPM": {"shortName": "JPMorgan Chase & Co.", "sector": "Financial Services", "industry": "Banks"},
    "V": {"shortName": "Visa Inc.", "sector": "Financial Services", "industry": "Credit Services"},
    "WMT": {"shortName": "Walmart Inc.", "sector": "Consumer Defensive", "industry": "Retail"},
    "DIS": {"shortName": "Walt Disney Co.", "sector": "Communication Services", "industry": "Entertainment"},
    "BA": {"shortName": "Boeing Co.", "sector": "Industrials", "industry": "Aerospace & Defense"},
    "INTC": {"shortName": "Intel Corporation", "sector": "Technology", "industry": "Semiconductors"},
    "AMD": {"shortName": "Advanced Micro Devices", "sector": "Technology", "industry": "Semiconductors"},
    "PYPL": {"shortName": "PayPal Holdings Inc.", "sector": "Financial Services", "industry": "Credit Services"},
    "CRM": {"shortName": "Salesforce Inc.", "sector": "Technology", "industry": "Software"},
    "UBER": {"shortName": "Uber Technologies Inc.", "sector": "Technology", "industry": "Software"},
    "COIN": {"shortName": "Coinbase Global Inc.", "sector": "Financial Services", "industry": "Financial Exchanges"},
    "SPOT": {"shortName": "Spotify Technology", "sector": "Communication Services", "industry": "Entertainment"},
}

# Map period strings to Yahoo v8 range/interval params
_PERIOD_MAP = {
    "1d": ("1d", "5m"),
    "5d": ("5d", "15m"),
    "1mo": ("1mo", "1d"),
    "3mo": ("3mo", "1d"),
    "6mo": ("6mo", "1d"),
    "1y": ("1y", "1d"),
    "2y": ("2y", "1d"),
    "5y": ("5y", "1wk"),
}


# --------------- Cache --------------------------------------------------------

def _cache_key(prefix: str, ticker: str, extra: str = "") -> str:
    raw = f"{prefix}_{ticker}_{extra}"
    return hashlib.md5(raw.encode()).hexdigest()


def _read_cache(key: str, ttl: int) -> dict | None:
    path = CACHE_DIR / f"{key}.json"
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        cached_at = data.get("_cached_at", 0)
        if time.time() - cached_at > ttl:
            return None
        return data
    except Exception:
        return None


def _write_cache(key: str, data: dict):
    data["_cached_at"] = time.time()
    path = CACHE_DIR / f"{key}.json"
    try:
        path.write_text(json.dumps(data, default=str), encoding="utf-8")
    except Exception:
        pass


# --------------- Session ------------------------------------------------------

_session: requests.Session | None = None
_crumb: str | None = None


def _get_session() -> requests.Session:
    """Reuse a single session with cookies across calls."""
    global _session
    if _session is None:
        _session = requests.Session()
        _session.headers.update({
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.5",
            "Connection": "keep-alive",
        })
        # Prime the session with cookies from Yahoo Finance
        try:
            _session.get("https://finance.yahoo.com", timeout=10)
        except Exception:
            pass
    return _session


def _get_crumb() -> str | None:
    """Fetch a crumb token for authenticated Yahoo API calls."""
    global _crumb
    if _crumb:
        return _crumb
    try:
        sess = _get_session()
        resp = sess.get("https://query2.finance.yahoo.com/v1/test/getcrumb", timeout=10)
        if resp.status_code == 200 and resp.text:
            _crumb = resp.text.strip()
            return _crumb
    except Exception:
        pass
    return None


# --------------- Yahoo v8 Chart API -------------------------------------------

def _fetch_chart(ticker: str, period: str = "2y") -> pd.DataFrame:
    """
    Fetch OHLCV data from Yahoo Finance v8 chart API.
    This endpoint is more resilient than the one yfinance uses.
    """
    sess = _get_session()
    yf_range, interval = _PERIOD_MAP.get(period, ("2y", "1d"))

    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
    params = {
        "range": yf_range,
        "interval": interval,
        "includePrePost": "false",
        "events": "div,splits",
    }

    crumb = _get_crumb()
    if crumb:
        params["crumb"] = crumb

    resp = sess.get(url, params=params, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    chart = data.get("chart", {}).get("result", [])
    if not chart:
        raise ValueError(f"No chart data for '{ticker}'")

    result = chart[0]
    timestamps = result.get("timestamp", [])
    quote = result.get("indicators", {}).get("quote", [{}])[0]

    if not timestamps:
        raise ValueError(f"Empty timestamps for '{ticker}'")

    df = pd.DataFrame({
        "Open": quote.get("open", []),
        "High": quote.get("high", []),
        "Low": quote.get("low", []),
        "Close": quote.get("close", []),
        "Volume": quote.get("volume", []),
    }, index=pd.to_datetime(timestamps, unit="s"))

    df.index.name = "Date"
    df = df.dropna(how="all")
    df = df.ffill()
    df = df.dropna()

    # Ensure volume is integer
    if "Volume" in df.columns:
        df["Volume"] = df["Volume"].fillna(0).astype(int)

    if df.empty:
        raise ValueError(f"No valid data for '{ticker}'")

    return df


def _extract_info_from_chart(ticker: str) -> dict:
    """
    Try to extract basic info from the v8 chart API meta field.
    """
    sess = _get_session()
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
    params = {"range": "1d", "interval": "1d"}

    crumb = _get_crumb()
    if crumb:
        params["crumb"] = crumb

    try:
        resp = sess.get(url, params=params, timeout=10)
        resp.raise_for_status()
        data = resp.json()
        chart = data.get("chart", {}).get("result", [])
        if chart:
            meta = chart[0].get("meta", {})
            return {
                "shortName": meta.get("shortName", meta.get("longName", ticker.upper())),
                "symbol": meta.get("symbol", ticker.upper()),
                "currency": meta.get("currency", "USD"),
                "exchangeName": meta.get("exchangeName", ""),
                "fiftyTwoWeekHigh": meta.get("fiftyTwoWeekHigh"),
                "fiftyTwoWeekLow": meta.get("fiftyTwoWeekLow"),
                "regularMarketPrice": meta.get("regularMarketPrice"),
            }
    except Exception:
        pass
    return {}


def _fetch_quote_summary(ticker: str) -> dict:
    """
    Fetch financial fundamentals from Yahoo quoteSummary endpoint.
    Uses crumb authentication. Returns dict with market_cap, pe, eps, etc.
    """
    sess = _get_session()
    crumb = _get_crumb()
    if not crumb:
        return {}

    url = f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{ticker}"
    params = {
        "modules": "financialData,defaultKeyStatistics,summaryDetail,price",
        "crumb": crumb,
    }

    try:
        resp = sess.get(url, params=params, timeout=10)
        resp.raise_for_status()
        data = resp.json()
        result = data.get("quoteSummary", {}).get("result", [])
        if not result:
            return {}

        r = result[0]
        financial = r.get("financialData", {})
        key_stats = r.get("defaultKeyStatistics", {})
        summary = r.get("summaryDetail", {})
        price_data = r.get("price", {})

        def _raw(obj):
            """Extract raw value from Yahoo's {raw: X, fmt: Y} structure."""
            if isinstance(obj, dict):
                return obj.get("raw")
            return obj

        info = {}
        # Market cap
        mc = _raw(price_data.get("marketCap")) or _raw(summary.get("marketCap"))
        if mc:
            info["marketCap"] = mc

        # P/E ratio
        pe = _raw(summary.get("trailingPE")) or _raw(key_stats.get("trailingPE"))
        if pe:
            info["trailingPE"] = pe

        # EPS
        eps = _raw(key_stats.get("trailingEps"))
        if eps:
            info["trailingEps"] = eps

        # Dividend yield
        dy = _raw(summary.get("dividendYield"))
        if dy:
            info["dividendYield"] = dy

        # Average volume
        av = _raw(summary.get("averageVolume"))
        if av:
            info["averageVolume"] = av

        # 52-week high/low
        h52 = _raw(summary.get("fiftyTwoWeekHigh"))
        if h52:
            info["fiftyTwoWeekHigh"] = h52
        l52 = _raw(summary.get("fiftyTwoWeekLow"))
        if l52:
            info["fiftyTwoWeekLow"] = l52

        # Name / sector
        sn = price_data.get("shortName") or price_data.get("longName")
        if sn:
            info["shortName"] = sn

        print(f"[quoteSummary] OK {ticker} - got {list(info.keys())}")
        return info

    except Exception as e:
        print(f"[quoteSummary] FAIL {ticker}: {e}")
        return {}


def _compute_stats_from_history(ticker: str) -> dict:
    """
    Compute financial stats (avg volume, 52-week high/low) from cached
    price history when the API can't provide them.
    """
    stats = {}
    try:
        # Try to use cached 2y or 1y history
        for period in ("2y", "1y"):
            cache_k = _cache_key("hist", ticker, period)
            cached = _read_cache(cache_k, ttl=86400 * 30)
            if cached and "data" in cached:
                df = pd.DataFrame(cached["data"])
                break
        else:
            return stats

        # Average volume (last 90 days)
        if "Volume" in df.columns:
            recent_vol = df["Volume"].tail(90)
            avg_vol = recent_vol.mean()
            if avg_vol and avg_vol > 0:
                stats["averageVolume"] = int(avg_vol)

        # 52-week high/low (last ~252 trading days)
        if "Close" in df.columns:
            year_data = df["Close"].tail(252)
            if len(year_data) > 0:
                stats["fiftyTwoWeekHigh"] = float(year_data.max())
                stats["fiftyTwoWeekLow"] = float(year_data.min())

    except Exception as e:
        print(f"[compute_stats] Error for {ticker}: {e}")

    return stats


# --------------- Public API ---------------------------------------------------

def fetch_history(ticker: str, period: str = "2y") -> pd.DataFrame:
    """
    Fetch OHLCV history for *ticker*.
    Uses v8 chart API directly (fast), with disk caching.
    """
    ticker = ticker.upper().strip()
    cache_k = _cache_key("hist", ticker, period)

    # 1. Fresh cache
    cached = _read_cache(cache_k, CACHE_TTL_HISTORY)
    if cached and "data" in cached:
        print(f"[cache] history {ticker} ({period})")
        df = pd.DataFrame(cached["data"])
        df.index = pd.to_datetime(df["_date"])
        df.index.name = "Date"
        df = df.drop(columns=["_date"])
        return df

    # 2. Fetch via v8 chart API
    last_error = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            print(f"[fetch] {ticker} ({period}) attempt {attempt}/{MAX_RETRIES}")
            df = _fetch_chart(ticker, period)
            # Cache it
            cache_data = df.copy()
            cache_data["_date"] = cache_data.index.astype(str)
            _write_cache(cache_k, {"data": cache_data.to_dict(orient="list")})
            print(f"[fetch] OK {ticker} ({period}) - {len(df)} rows")
            return df
        except Exception as e:
            last_error = e
            print(f"[fetch] FAIL {ticker} attempt {attempt}: {e}")
            if attempt < MAX_RETRIES:
                time.sleep(RETRY_DELAY)

    # 3. Stale cache as last resort
    stale = _read_cache(cache_k, ttl=86400 * 30)
    if stale and "data" in stale:
        print(f"[cache] stale data for {ticker} (last resort)")
        df = pd.DataFrame(stale["data"])
        df.index = pd.to_datetime(df["_date"])
        df.index.name = "Date"
        df = df.drop(columns=["_date"])
        return df

    raise ValueError(
        f"Could not fetch data for '{ticker}'. "
        f"Yahoo Finance may be temporarily blocking requests. "
        f"Last error: {last_error}"
    )


def fetch_info(ticker: str) -> dict:
    """
    Fetch company info + financial fundamentals for *ticker*.

    Strategy:
      1. Check cache
      2. Try Yahoo quoteSummary (has market cap, PE, EPS, avg volume)
      3. Try chart meta (has name, 52w high/low)
      4. Compute stats from cached price history (avg volume, 52w)
      5. Merge with known stocks fallback data
    """
    ticker = ticker.upper().strip()
    cache_k = _cache_key("info_v2", ticker)

    # 1. Cache
    cached = _read_cache(cache_k, CACHE_TTL_INFO)
    if cached:
        clean = {k: v for k, v in cached.items() if not k.startswith("_")}
        if clean and clean.get("marketCap"):
            print(f"[cache] info {ticker}")
            return clean

    # 2. Try quoteSummary for financial fundamentals
    summary_info = _fetch_quote_summary(ticker)

    # 3. Try chart meta for basics
    chart_info = _extract_info_from_chart(ticker)

    # 4. Compute from history as fallback for volume/52w
    computed = _compute_stats_from_history(ticker)

    # 5. Known stocks fallback
    known = KNOWN_STOCKS.get(ticker, {})

    # Merge: known < computed < chart < summary (later values override)
    merged = {}
    merged.update(known)
    merged.update({k: v for k, v in computed.items() if v is not None})
    merged.update({k: v for k, v in chart_info.items() if v is not None})
    merged.update({k: v for k, v in summary_info.items() if v is not None})

    if not merged.get("shortName"):
        merged["shortName"] = ticker

    merged["symbol"] = ticker
    merged.setdefault("currency", "USD")
    merged.setdefault("sector", "N/A")
    merged.setdefault("industry", "N/A")

    _write_cache(cache_k, merged)

    has_financials = bool(merged.get("marketCap") or merged.get("trailingPE"))
    print(f"[info] {ticker}: {merged.get('shortName', ticker)} (financials={'yes' if has_financials else 'no'})")
    return merged
