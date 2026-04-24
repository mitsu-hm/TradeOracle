/* ============================================================= */
/*  Paper Trading Engine — localStorage-backed simulation         */
/* ============================================================= */

const STARTING_CASH = 100000;
const STORAGE_KEY = "tradeoracle_paper_portfolio";

class PaperTradingEngine {
    constructor() {
        this.portfolio = this.load();
    }

    load() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) return JSON.parse(saved);
        } catch(e) { console.warn("Portfolio load failed", e); }
        return this.defaultPortfolio();
    }

    defaultPortfolio() {
        return { cash: STARTING_CASH, holdings: {}, trades: [] };
    }

    save() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.portfolio)); }
        catch(e) { console.warn("Portfolio save failed", e); }
    }

    reset() {
        this.portfolio = this.defaultPortfolio();
        this.save();
    }

    buy(symbol, shares, price) {
        symbol = symbol.toUpperCase();
        const cost = shares * price;
        if (cost > this.portfolio.cash) {
            return { success: false, error: `Insufficient funds. Need $${cost.toFixed(2)}, have $${this.portfolio.cash.toFixed(2)}` };
        }
        this.portfolio.cash -= cost;
        if (!this.portfolio.holdings[symbol]) {
            this.portfolio.holdings[symbol] = { shares: 0, avgCost: 0 };
        }
        const h = this.portfolio.holdings[symbol];
        const totalShares = h.shares + shares;
        h.avgCost = ((h.avgCost * h.shares) + cost) / totalShares;
        h.shares = totalShares;

        this.portfolio.trades.unshift({
            type: "BUY", symbol, shares, price,
            total: cost, time: new Date().toISOString()
        });
        this.save();
        return { success: true, message: `Bought ${shares} shares of ${symbol} at $${price.toFixed(2)}` };
    }

    sell(symbol, shares, price) {
        symbol = symbol.toUpperCase();
        const h = this.portfolio.holdings[symbol];
        if (!h || h.shares < shares) {
            return { success: false, error: `Not enough shares. Own ${h ? h.shares : 0} of ${symbol}` };
        }
        const revenue = shares * price;
        this.portfolio.cash += revenue;
        h.shares -= shares;
        if (h.shares === 0) delete this.portfolio.holdings[symbol];

        this.portfolio.trades.unshift({
            type: "SELL", symbol, shares, price,
            total: revenue, time: new Date().toISOString()
        });
        this.save();
        return { success: true, message: `Sold ${shares} shares of ${symbol} at $${price.toFixed(2)}` };
    }

    getHoldingsValue(priceMap) {
        let val = 0;
        for (const [sym, h] of Object.entries(this.portfolio.holdings)) {
            val += h.shares * (priceMap[sym] || h.avgCost);
        }
        return val;
    }

    getTotalValue(priceMap) {
        return this.portfolio.cash + this.getHoldingsValue(priceMap);
    }

    getPnL(priceMap) {
        const total = this.getTotalValue(priceMap);
        return { value: total - STARTING_CASH, pct: ((total - STARTING_CASH) / STARTING_CASH) * 100 };
    }
}

/* ============================================================= */
/*  Paper Trading UI                                               */
/* ============================================================= */

const paperEngine = new PaperTradingEngine();
let livePriceCache = {};

function formatPriceVal(n) {
    if (n == null) return "—";
    return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatNum(n) {
    if (n == null) return "—";
    if (Math.abs(n) >= 1e12) return (n/1e12).toFixed(2) + "T";
    if (Math.abs(n) >= 1e9) return (n/1e9).toFixed(2) + "B";
    if (Math.abs(n) >= 1e6) return (n/1e6).toFixed(2) + "M";
    if (Math.abs(n) >= 1e3) return (n/1e3).toFixed(1) + "K";
    return n.toLocaleString();
}

async function fetchLivePrice(ticker) {
    try {
        const resp = await fetch(`/api/stock/${ticker}`);
        const data = await resp.json();
        if (data.success) {
            livePriceCache[ticker.toUpperCase()] = data.current_price;
            return data.current_price;
        }
    } catch(e) { console.warn("Price fetch failed:", e); }
    return livePriceCache[ticker.toUpperCase()] || null;
}

function renderPortfolioUI() {
    const p = paperEngine.portfolio;
    document.getElementById("port-cash").textContent = formatPriceVal(p.cash);

    const holdingsVal = paperEngine.getHoldingsValue(livePriceCache);
    document.getElementById("port-holdings-value").textContent = formatPriceVal(holdingsVal);

    const total = p.cash + holdingsVal;
    document.getElementById("port-total").textContent = formatPriceVal(total);

    const pnl = total - STARTING_CASH;
    const pnlPct = ((pnl / STARTING_CASH) * 100).toFixed(2);
    const pnlEl = document.getElementById("port-pnl");
    const sign = pnl >= 0 ? "+" : "";
    pnlEl.textContent = `${sign}${formatPriceVal(pnl)} (${sign}${pnlPct}%)`;
    pnlEl.className = `port-stat-value ${pnl >= 0 ? "positive" : "negative"}`;

    // Holdings table
    const tbody = document.getElementById("holdings-tbody");
    const entries = Object.entries(p.holdings);
    if (entries.length === 0) {
        tbody.innerHTML = '<tr class="empty-holdings"><td colspan="5">No holdings yet. Make your first trade!</td></tr>';
    } else {
        tbody.innerHTML = entries.map(([sym, h]) => {
            const cur = livePriceCache[sym] || h.avgCost;
            const pl = (cur - h.avgCost) * h.shares;
            const plPct = ((cur - h.avgCost) / h.avgCost * 100).toFixed(2);
            const isUp = pl >= 0;
            return `<tr>
                <td class="holding-sym">${sym}</td>
                <td>${h.shares}</td>
                <td>${formatPriceVal(h.avgCost)}</td>
                <td>${formatPriceVal(cur)}</td>
                <td class="${isUp ? 'positive' : 'negative'}">${isUp ? '+' : ''}${formatPriceVal(pl)} (${isUp ? '+' : ''}${plPct}%)</td>
            </tr>`;
        }).join("");
    }

    // Trade history
    const histList = document.getElementById("trade-history-list");
    if (p.trades.length === 0) {
        histList.innerHTML = '<div class="empty-history">No trades yet.</div>';
    } else {
        histList.innerHTML = p.trades.slice(0, 50).map(t => {
            const d = new Date(t.time);
            const timeStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
            return `<div class="trade-history-item ${t.type.toLowerCase()}">
                <div class="trade-hist-left">
                    <span class="trade-hist-type ${t.type.toLowerCase()}">${t.type}</span>
                    <span class="trade-hist-symbol">${t.symbol}</span>
                    <span class="trade-hist-detail">${t.shares} @ ${formatPriceVal(t.price)}</span>
                </div>
                <div class="trade-hist-right">
                    <span class="trade-hist-total">${formatPriceVal(t.total)}</span>
                    <span class="trade-hist-time">${timeStr}</span>
                </div>
            </div>`;
        }).join("");
    }
}

function initPaperTrading() {
    const tickerInput = document.getElementById("trade-ticker");
    const sharesInput = document.getElementById("trade-shares");
    const livePrice = document.getElementById("trade-live-price");
    const estCost = document.getElementById("trade-estimated-cost");
    const msgEl = document.getElementById("trade-message");

    let currentTradePrice = null;

    // Auto-fill ticker from current stock
    if (typeof currentTicker !== "undefined" && currentTicker) {
        tickerInput.value = currentTicker;
    }

    // Fetch price when ticker changes
    let priceTimeout;
    tickerInput.addEventListener("input", () => {
        clearTimeout(priceTimeout);
        priceTimeout = setTimeout(async () => {
            const t = tickerInput.value.trim().toUpperCase();
            if (t.length >= 1) {
                livePrice.textContent = "Loading...";
                const p = await fetchLivePrice(t);
                if (p) {
                    currentTradePrice = p;
                    livePrice.textContent = formatPriceVal(p);
                    updateEstCost();
                } else {
                    livePrice.textContent = "Not found";
                    currentTradePrice = null;
                }
            }
        }, 400);
    });

    sharesInput.addEventListener("input", updateEstCost);

    function updateEstCost() {
        const shares = parseInt(sharesInput.value) || 0;
        if (currentTradePrice && shares > 0) {
            estCost.textContent = formatPriceVal(currentTradePrice * shares);
        } else {
            estCost.textContent = "—";
        }
    }

    function showMsg(text, isError) {
        msgEl.textContent = text;
        msgEl.className = `trade-message ${isError ? 'error' : 'success'}`;
        msgEl.classList.remove("hidden");
        setTimeout(() => msgEl.classList.add("hidden"), 4000);
    }

    document.getElementById("trade-buy").addEventListener("click", async () => {
        const sym = tickerInput.value.trim().toUpperCase();
        const shares = parseInt(sharesInput.value);
        if (!sym) return showMsg("Enter a ticker symbol", true);
        if (!shares || shares < 1) return showMsg("Enter number of shares", true);

        if (!currentTradePrice) {
            const p = await fetchLivePrice(sym);
            if (!p) return showMsg("Could not fetch price for " + sym, true);
            currentTradePrice = p;
        }

        const result = paperEngine.buy(sym, shares, currentTradePrice);
        showMsg(result.success ? result.message : result.error, !result.success);
        renderPortfolioUI();
    });

    document.getElementById("trade-sell").addEventListener("click", async () => {
        const sym = tickerInput.value.trim().toUpperCase();
        const shares = parseInt(sharesInput.value);
        if (!sym) return showMsg("Enter a ticker symbol", true);
        if (!shares || shares < 1) return showMsg("Enter number of shares", true);

        if (!currentTradePrice) {
            const p = await fetchLivePrice(sym);
            if (!p) return showMsg("Could not fetch price for " + sym, true);
            currentTradePrice = p;
        }

        const result = paperEngine.sell(sym, shares, currentTradePrice);
        showMsg(result.success ? result.message : result.error, !result.success);
        renderPortfolioUI();
    });

    document.getElementById("portfolio-reset").addEventListener("click", () => {
        if (confirm("Reset portfolio to $100,000? All trade history will be lost.")) {
            paperEngine.reset();
            livePriceCache = {};
            renderPortfolioUI();
            showMsg("Portfolio reset to $100,000.00", false);
        }
    });

    renderPortfolioUI();
}

// Auto-fill trade ticker when stock is loaded
function updateTradeTicker(ticker, price) {
    const el = document.getElementById("trade-ticker");
    if (el) el.value = ticker;
    const lp = document.getElementById("trade-live-price");
    if (lp) lp.textContent = formatPriceVal(price);
    livePriceCache[ticker] = price;
}
