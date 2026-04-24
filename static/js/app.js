/* ============================================================= */
/*  TradeOracle — Core Frontend Application                        */
/* ============================================================= */

const API = "";
let priceChart = null;
let currentTicker = "";
let currentPredData = null;

/* ---------- DOM refs ---------- */
const searchInput   = document.getElementById("search-input");
const searchBtn     = document.getElementById("search-btn");
const emptyState    = document.getElementById("empty-state");
const loadingState  = document.getElementById("loading-state");
const errorState    = document.getElementById("error-state");
const results       = document.getElementById("results");
const loadingTicker = document.getElementById("loading-ticker");
const errorMessage  = document.getElementById("error-message");
const errorRetry    = document.getElementById("error-retry-btn");
const paperPanel    = document.getElementById("paper-trading-panel");

/* ============================================================= */
/*  Helpers                                                        */
/* ============================================================= */

function show(el)  { if (el) el.classList.remove("hidden"); }
function hide(el)  { if (el) el.classList.add("hidden"); }

function showOnly(target) {
    [emptyState, loadingState, errorState, results].forEach(el => hide(el));
    show(target);
}

function formatNumber(n) {
    if (n == null) return "—";
    if (Math.abs(n) >= 1e12) return (n / 1e12).toFixed(2) + "T";
    if (Math.abs(n) >= 1e9)  return (n / 1e9).toFixed(2) + "B";
    if (Math.abs(n) >= 1e6)  return (n / 1e6).toFixed(2) + "M";
    if (Math.abs(n) >= 1e3)  return (n / 1e3).toFixed(1) + "K";
    return n.toLocaleString();
}

function formatPrice(n) {
    if (n == null) return "—";
    return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(dateStr) {
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/* ============================================================= */
/*  Tab Navigation (Dashboard vs Paper Trading)                    */
/* ============================================================= */

let activeTab = "dashboard";

function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".nav-tab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));

    if (tab === "dashboard") {
        show(document.getElementById("dashboard"));
        hide(paperPanel);
        // Show appropriate dashboard state
        if (currentTicker && currentPredData) showOnly(results);
        else showOnly(emptyState);
    } else if (tab === "trading") {
        hide(emptyState); hide(loadingState); hide(errorState); hide(results);
        hide(document.querySelector(".dashboard > .empty-state"));
        show(paperPanel);
        if (typeof initPaperTrading === "function") initPaperTrading();
        if (currentTicker && typeof updateTradeTicker === "function") {
            const price = currentPredData?.current_price;
            updateTradeTicker(currentTicker, price);
        }
    }
}

/* ============================================================= */
/*  Loading animation steps                                        */
/* ============================================================= */

function animateLoadingSteps() {
    const steps = ["step-fetch", "step-features", "step-train", "step-predict"];
    let i = 0;
    const interval = setInterval(() => {
        if (i > 0) {
            const prev = document.getElementById(steps[i - 1]);
            prev.classList.remove("active");
            prev.classList.add("done");
        }
        if (i < steps.length) {
            document.getElementById(steps[i]).classList.add("active");
            i++;
        } else {
            clearInterval(interval);
        }
    }, 1200);
    return interval;
}

function resetLoadingSteps() {
    ["step-fetch", "step-features", "step-train", "step-predict"].forEach(id => {
        const el = document.getElementById(id);
        el.classList.remove("active", "done");
    });
}

/* ============================================================= */
/*  API calls                                                      */
/* ============================================================= */

async function fetchPrediction(ticker) {
    const resp = await fetch(`${API}/api/predict/${ticker}`);
    if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch prediction");
    }
    return resp.json();
}

async function fetchStockInfo(ticker) {
    const resp = await fetch(`${API}/api/stock/${ticker}`);
    if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch stock info");
    }
    return resp.json();
}

async function fetchTrending() {
    try {
        const resp = await fetch(`${API}/api/trending`);
        const data = await resp.json();
        if (data.success) renderTrending(data.stocks);
    } catch (e) {
        console.warn("Could not load trending:", e);
    }
}

/* ============================================================= */
/*  Main predict flow                                              */
/* ============================================================= */

async function predict(ticker) {
    ticker = ticker.trim().toUpperCase();
    if (!ticker) return;

    currentTicker = ticker;
    searchInput.value = ticker;
    loadingTicker.textContent = ticker;

    // Switch to dashboard tab if on trading
    if (activeTab !== "dashboard") switchTab("dashboard");

    showOnly(loadingState);
    resetLoadingSteps();
    const stepAnim = animateLoadingSteps();

    try {
        const [predData, infoData] = await Promise.all([
            fetchPrediction(ticker),
            fetchStockInfo(ticker),
        ]);

        clearInterval(stepAnim);
        if (!predData.success) throw new Error(predData.error || "Prediction failed");

        currentPredData = predData;
        renderResults(predData, infoData);
        showOnly(results);

        // Update paper trading ticker
        if (typeof updateTradeTicker === "function") {
            updateTradeTicker(ticker, predData.current_price);
        }

        // Draw annotations
        if (typeof renderAnnotationList === "function") renderAnnotationList();
        if (typeof drawAnnotationsOnChart === "function") setTimeout(drawAnnotationsOnChart, 300);

        // Reset timeframe to 3mo
        document.querySelectorAll(".tf-tab").forEach(t => t.classList.remove("active"));
        document.querySelector('.tf-tab[data-tf="3mo"]')?.classList.add("active");
        hide(document.getElementById("tf-stats-bar"));

        results.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
        clearInterval(stepAnim);
        errorMessage.textContent = err.message;
        showOnly(errorState);
    }
}

/* ============================================================= */
/*  Render results                                                 */
/* ============================================================= */

function renderResults(pred, info) {
    const stockInfo = info.success ? info.info : {};
    document.getElementById("stock-name").textContent = stockInfo.name || currentTicker;
    document.getElementById("stock-symbol").textContent = currentTicker;
    document.getElementById("stock-sector").textContent = stockInfo.sector || "";

    document.getElementById("current-price").textContent = formatPrice(pred.current_price);
    const changeEl = document.getElementById("price-change");
    const sign = pred.price_change >= 0 ? "+" : "";
    changeEl.textContent = `${sign}$${pred.price_change.toFixed(2)} (${sign}${pred.price_change_pct.toFixed(2)}%)`;
    changeEl.className = `price-change ${pred.price_change >= 0 ? "positive" : "negative"}`;

    document.getElementById("stat-market-cap").textContent = stockInfo.market_cap ? formatNumber(stockInfo.market_cap) : "--";
    document.getElementById("stat-pe").textContent = stockInfo.pe_ratio ? stockInfo.pe_ratio.toFixed(2) : "--";
    document.getElementById("stat-52high").textContent = stockInfo.week_52_high ? formatPrice(stockInfo.week_52_high) : "--";
    document.getElementById("stat-52low").textContent = stockInfo.week_52_low ? formatPrice(stockInfo.week_52_low) : "--";
    document.getElementById("stat-volume").textContent = stockInfo.avg_volume ? formatNumber(stockInfo.avg_volume) : "--";
    document.getElementById("stat-eps").textContent = stockInfo.eps ? "$" + stockInfo.eps.toFixed(2) : "--";

    renderChart(pred.historical, pred.predictions);
    renderForecast(pred.predictions);

    document.getElementById("model-accuracy").querySelector("span").textContent = `R² ${pred.model_metrics.r2_score.toFixed(3)}`;
    document.getElementById("metric-mae").textContent = "$" + pred.model_metrics.mae.toFixed(2);
    document.getElementById("metric-samples").textContent = formatNumber(pred.model_metrics.training_samples);

    renderIndicators(pred.indicators);

    if (window.lucide) lucide.createIcons();
}

/* ============================================================= */
/*  Chart                                                          */
/* ============================================================= */

function renderChart(historical, predictions) {
    const ctx = document.getElementById("price-chart").getContext("2d");
    if (priceChart) priceChart.destroy();

    const histLabels = historical.map(h => h.date);
    const histPrices = historical.map(h => h.close);
    const predLabels = predictions.map(p => p.date);
    const predPrices = predictions.map(p => p.predicted_price);

    const gradientHist = ctx.createLinearGradient(0, 0, 0, 350);
    gradientHist.addColorStop(0, "rgba(0, 212, 255, 0.25)");
    gradientHist.addColorStop(1, "rgba(0, 212, 255, 0.0)");

    const gradientPred = ctx.createLinearGradient(0, 0, 0, 350);
    gradientPred.addColorStop(0, "rgba(124, 58, 237, 0.25)");
    gradientPred.addColorStop(1, "rgba(124, 58, 237, 0.0)");

    priceChart = new Chart(ctx, {
        type: "line",
        data: {
            labels: [...histLabels, ...predLabels],
            datasets: [
                {
                    label: "Historical Price",
                    data: [...histPrices, ...new Array(predLabels.length).fill(null)],
                    borderColor: "#00d4ff",
                    backgroundColor: gradientHist,
                    borderWidth: 2, fill: true, tension: 0.3,
                    pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: "#00d4ff",
                },
                {
                    label: "Predicted Price",
                    data: [...new Array(histLabels.length - 1).fill(null), histPrices[histPrices.length - 1], ...predPrices],
                    borderColor: "#7c3aed",
                    backgroundColor: gradientPred,
                    borderWidth: 2.5, borderDash: [6, 4], fill: true, tension: 0.3,
                    pointRadius: 4, pointBackgroundColor: "#7c3aed",
                    pointBorderColor: "#fff", pointBorderWidth: 1.5, pointHoverRadius: 7,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            onClick: (typeof handleChartClick === "function") ? handleChartClick : undefined,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(13, 13, 20, 0.95)",
                    titleColor: "#eaeaf0", bodyColor: "#eaeaf0",
                    borderColor: "rgba(255,255,255,0.08)", borderWidth: 1,
                    cornerRadius: 10, padding: 12,
                    titleFont: { family: "'Inter'", weight: "600" },
                    bodyFont: { family: "'JetBrains Mono'" },
                    callbacks: {
                        label: ctx => {
                            if (ctx.raw == null) return null;
                            return `${ctx.dataset.label}: $${ctx.raw.toFixed(2)}`;
                        },
                    },
                },
            },
            scales: {
                x: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#55556a", font: { size: 10, family: "'Inter'" }, maxTicksLimit: 12, maxRotation: 0 },
                },
                y: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#55556a", font: { size: 11, family: "'JetBrains Mono'" }, callback: v => "$" + v.toFixed(0) },
                },
            },
        },
    });
}

/* ============================================================= */
/*  Forecast list                                                  */
/* ============================================================= */

function renderForecast(predictions) {
    const list = document.getElementById("forecast-list");
    list.innerHTML = predictions.map(p => {
        const isUp = p.change_pct >= 0;
        const sign = isUp ? "+" : "";
        return `
            <div class="forecast-item">
                <span class="forecast-date">${formatDate(p.date)}</span>
                <span class="forecast-price">${formatPrice(p.predicted_price)}</span>
                <span class="forecast-change ${isUp ? "up" : "down"}">${sign}${p.change_pct.toFixed(2)}%</span>
            </div>`;
    }).join("");
}

/* ============================================================= */
/*  Indicators                                                     */
/* ============================================================= */

function renderIndicators(ind) {
    document.getElementById("ind-sma20").textContent = formatPrice(ind.sma_20);
    document.getElementById("ind-sma50").textContent = formatPrice(ind.sma_50);
    document.getElementById("ind-rsi").textContent = ind.rsi_14.toFixed(1);
    document.getElementById("ind-macd").textContent = ind.macd.toFixed(4);
    document.getElementById("ind-macd-signal").textContent = ind.macd_signal.toFixed(4);
    document.getElementById("ind-volatility").textContent = (ind.volatility * 100).toFixed(2) + "%";

    const rsiBar = document.getElementById("rsi-bar");
    rsiBar.style.width = ind.rsi_14 + "%";
    if (ind.rsi_14 > 70) rsiBar.style.background = "#ef4444";
    else if (ind.rsi_14 < 30) rsiBar.style.background = "#22c55e";
    else rsiBar.style.background = "#00d4ff";

    const badge = document.getElementById("signal-badge");
    const signalText = document.getElementById("signal-text");
    badge.className = "signal-badge";

    if (ind.rsi_14 < 35 && ind.macd > ind.macd_signal) {
        signalText.textContent = "Bullish Signal";
        badge.classList.add("bullish");
    } else if (ind.rsi_14 > 65 && ind.macd < ind.macd_signal) {
        signalText.textContent = "Bearish Signal";
        badge.classList.add("bearish");
    } else {
        signalText.textContent = "Neutral";
    }
}

/* ============================================================= */
/*  Trending sidebar                                               */
/* ============================================================= */

function renderTrending(stocks) {
    const list = document.getElementById("trending-list");
    list.innerHTML = stocks.map(s => {
        const isUp = s.change >= 0;
        const sign = isUp ? "+" : "";
        return `
            <div class="trending-item" data-ticker="${s.symbol}">
                <div class="trending-left">
                    <span class="trending-symbol">${s.symbol}</span>
                    <span class="trending-name">${s.name}</span>
                </div>
                <div class="trending-right">
                    <span class="trending-price">${formatPrice(s.price)}</span>
                    <span class="trending-change ${isUp ? "up" : "down"}">${sign}${s.change_pct.toFixed(2)}%</span>
                </div>
            </div>`;
    }).join("");

    list.querySelectorAll(".trending-item").forEach(item => {
        item.addEventListener("click", () => predict(item.dataset.ticker));
    });
}

/* ============================================================= */
/*  Event listeners                                                */
/* ============================================================= */

searchBtn.addEventListener("click", () => predict(searchInput.value));
searchInput.addEventListener("keydown", e => { if (e.key === "Enter") predict(searchInput.value); });
errorRetry.addEventListener("click", () => { if (currentTicker) predict(currentTicker); else showOnly(emptyState); });

document.querySelectorAll(".quick-pick").forEach(el => {
    el.addEventListener("click", () => predict(el.dataset.ticker));
});

// Nav tabs
document.querySelectorAll(".nav-tab").forEach(tab => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

/* ============================================================= */
/*  Theme Toggle                                                   */
/* ============================================================= */

const THEME_KEY = "tradeoracle_theme";

function getTheme() {
    return localStorage.getItem(THEME_KEY) || "dark";
}

function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    // Update chart grid/tick colors if chart exists
    if (priceChart) {
        const gridColor = theme === "light" ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.03)";
        const tickColor = theme === "light" ? "#8a8aa2" : "#55556a";
        priceChart.options.scales.x.grid.color = gridColor;
        priceChart.options.scales.y.grid.color = gridColor;
        priceChart.options.scales.x.ticks.color = tickColor;
        priceChart.options.scales.y.ticks.color = tickColor;
        priceChart.update("none");
    }
}

function toggleTheme() {
    const current = getTheme();
    setTheme(current === "dark" ? "light" : "dark");
    if (window.lucide) lucide.createIcons();
}

// Apply saved theme immediately (before DOM ready to avoid flash)
setTheme(getTheme());

/* ============================================================= */
/*  Init                                                           */
/* ============================================================= */

document.addEventListener("DOMContentLoaded", () => {
    if (window.lucide) lucide.createIcons();
    fetchTrending();

    // Init sub-modules
    if (typeof initTimeframeTabs === "function") initTimeframeTabs();
    if (typeof initAnnotations === "function") initAnnotations();
    if (typeof initPaperTrading === "function") initPaperTrading();

    // Theme toggle
    const themeToggle = document.getElementById("theme-toggle");
    if (themeToggle) {
        themeToggle.addEventListener("click", toggleTheme);
    }

    // Set default tab
    switchTab("dashboard");
});
