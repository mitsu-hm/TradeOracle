/* ============================================================= */
/*  Multi-Timeframe Analysis                                       */
/* ============================================================= */

let activeTimeframe = "3mo";

async function fetchTimeframeData(ticker, tf) {
    const resp = await fetch(`/api/timeframe/${ticker}?tf=${tf}`);
    if (!resp.ok) throw new Error("Failed to fetch timeframe data");
    return resp.json();
}

function renderTimeframeChart(data) {
    const ctx = document.getElementById("price-chart").getContext("2d");
    if (typeof priceChart !== "undefined" && priceChart) priceChart.destroy();

    const labels = data.history.map(h => h.date);
    const prices = data.history.map(h => h.close);

    const gradient = ctx.createLinearGradient(0, 0, 0, 350);
    gradient.addColorStop(0, "rgba(0, 212, 255, 0.25)");
    gradient.addColorStop(1, "rgba(0, 212, 255, 0.0)");

    priceChart = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [{
                label: "Price",
                data: prices,
                borderColor: "#00d4ff",
                backgroundColor: gradient,
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointRadius: labels.length > 100 ? 0 : 2,
                pointHoverRadius: 5,
                pointHoverBackgroundColor: "#00d4ff",
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            onClick: handleChartClick,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(13, 13, 20, 0.95)",
                    titleColor: "#eaeaf0",
                    bodyColor: "#eaeaf0",
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    cornerRadius: 10,
                    padding: 12,
                    callbacks: {
                        label: ctx => ctx.raw == null ? null : `Price: $${ctx.raw.toFixed(2)}`,
                    },
                },
            },
            scales: {
                x: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#55556a", font: { size: 10 }, maxTicksLimit: 12, maxRotation: 0 },
                },
                y: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#55556a", font: { size: 11 }, callback: v => "$" + v.toFixed(0) },
                },
            },
        },
    });

    // Draw annotations on the chart
    if (typeof drawAnnotationsOnChart === "function") drawAnnotationsOnChart();
}

function renderTimeframeStats(stats) {
    const bar = document.getElementById("tf-stats-bar");
    bar.classList.remove("hidden");

    const retEl = document.getElementById("tf-period-return");
    retEl.textContent = (stats.period_return >= 0 ? "+" : "") + stats.period_return + "%";
    retEl.className = `tf-stat-value ${stats.period_return >= 0 ? "positive" : "negative"}`;

    document.getElementById("tf-period-high").textContent = "$" + stats.period_high;
    document.getElementById("tf-period-low").textContent = "$" + stats.period_low;
    document.getElementById("tf-avg-volume").textContent = formatNum(stats.avg_volume);
    document.getElementById("tf-data-points").textContent = stats.data_points;
}

function renderTimeframeIndicators(indicators) {
    if (indicators.sma_20 != null) document.getElementById("ind-sma20").textContent = "$" + indicators.sma_20;
    if (indicators.sma_50 != null) document.getElementById("ind-sma50").textContent = "$" + indicators.sma_50;
    if (indicators.rsi_14 != null) {
        document.getElementById("ind-rsi").textContent = indicators.rsi_14.toFixed(1);
        const rsiBar = document.getElementById("rsi-bar");
        rsiBar.style.width = indicators.rsi_14 + "%";
        rsiBar.style.background = indicators.rsi_14 > 70 ? "#ef4444" : indicators.rsi_14 < 30 ? "#22c55e" : "#00d4ff";
    }
    if (indicators.macd != null) document.getElementById("ind-macd").textContent = indicators.macd.toFixed(4);
    if (indicators.macd_signal != null) document.getElementById("ind-macd-signal").textContent = indicators.macd_signal.toFixed(4);
    if (indicators.volatility != null) document.getElementById("ind-volatility").textContent = (indicators.volatility * 100).toFixed(2) + "%";
}

async function switchTimeframe(ticker, tf) {
    if (!ticker) return;
    activeTimeframe = tf;

    // Update tab UI
    document.querySelectorAll(".tf-tab").forEach(t => t.classList.remove("active"));
    document.querySelector(`.tf-tab[data-tf="${tf}"]`)?.classList.add("active");

    try {
        const data = await fetchTimeframeData(ticker, tf);
        if (!data.success) return;
        renderTimeframeChart(data);
        renderTimeframeStats(data.stats);
        renderTimeframeIndicators(data.indicators);
    } catch(e) {
        console.error("Timeframe switch error:", e);
    }
}

function initTimeframeTabs() {
    document.querySelectorAll(".tf-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            const tf = tab.dataset.tf;
            if (typeof currentTicker !== "undefined" && currentTicker) {
                switchTimeframe(currentTicker, tf);
            }
        });
    });
}
