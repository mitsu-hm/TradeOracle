/* ============================================================= */
/*  Chart Annotations — localStorage-backed                        */
/*  Supports: point notes, trend lines, support/resistance lines   */
/* ============================================================= */

const ANN_STORAGE_KEY = "tradeoracle_annotations";
const LINE_STORAGE_KEY = "tradeoracle_lines";
let annotationMode = false;
let lineDrawMode = false;   // sub-mode: drawing a line
let annotations = {};
let drawnLines = {};        // {ticker: [{id, x0, y0, x1, y1, label, lineType, color}]}
let editingAnnotationId = null;
let lineStartPoint = null;  // temp start point while drawing

function loadAnnotations() {
    try {
        const saved = localStorage.getItem(ANN_STORAGE_KEY);
        if (saved) annotations = JSON.parse(saved);
    } catch(e) { annotations = {}; }
    try {
        const savedLines = localStorage.getItem(LINE_STORAGE_KEY);
        if (savedLines) drawnLines = JSON.parse(savedLines);
    } catch(e) { drawnLines = {}; }
}

function saveAnnotations() {
    try { localStorage.setItem(ANN_STORAGE_KEY, JSON.stringify(annotations)); }
    catch(e) { console.warn("Annotation save failed"); }
    try { localStorage.setItem(LINE_STORAGE_KEY, JSON.stringify(drawnLines)); }
    catch(e) { console.warn("Line save failed"); }
}

function getTickerAnnotations(ticker) {
    if (!ticker) return [];
    return annotations[ticker] || [];
}

function getTickerLines(ticker) {
    if (!ticker) return [];
    return drawnLines[ticker] || [];
}

function addAnnotation(ticker, ann) {
    if (!annotations[ticker]) annotations[ticker] = [];
    ann.id = "ann_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    ann.createdAt = new Date().toISOString();
    annotations[ticker].push(ann);
    saveAnnotations();
    return ann;
}

function addLine(ticker, line) {
    if (!drawnLines[ticker]) drawnLines[ticker] = [];
    line.id = "line_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    line.createdAt = new Date().toISOString();
    drawnLines[ticker].push(line);
    saveAnnotations();
    return line;
}

function deleteLine(ticker, id) {
    if (!drawnLines[ticker]) return;
    drawnLines[ticker] = drawnLines[ticker].filter(l => l.id !== id);
    if (drawnLines[ticker].length === 0) delete drawnLines[ticker];
    saveAnnotations();
}

function deleteAnnotation(ticker, id) {
    if (!annotations[ticker]) return;
    annotations[ticker] = annotations[ticker].filter(a => a.id !== id);
    if (annotations[ticker].length === 0) delete annotations[ticker];
    saveAnnotations();
}

function clearAnnotations(ticker) {
    delete annotations[ticker];
    delete drawnLines[ticker];
    saveAnnotations();
}

/* ---- Get chart coords from mouse event ---- */
function getChartPoint(event, chart) {
    if (!chart) return null;
    const rect = chart.canvas.getBoundingClientRect();
    const x = event.native ? event.native.offsetX : (event.x - rect.left);
    const y = event.native ? event.native.offsetY : (event.y - rect.top);

    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    const xVal = xScale.getValueForPixel(x);
    const yVal = yScale.getValueForPixel(y);

    const labelIndex = Math.round(xVal);
    const labels = chart.data.labels;
    if (labelIndex < 0 || labelIndex >= labels.length) return null;

    return {
        index: labelIndex,
        date: labels[labelIndex],
        price: parseFloat(yVal.toFixed(2)),
        pixelX: x,
        pixelY: y,
    };
}

/* ---- Chart click handler ---- */
function handleChartClick(event, elements, chart) {
    if (!annotationMode) return;
    if (!chart) chart = priceChart;
    if (!chart) return;

    const point = getChartPoint(event, chart);
    if (!point) return;

    // LINE DRAWING MODE: two-click line creation
    if (lineDrawMode) {
        if (!lineStartPoint) {
            // First click: set start point
            lineStartPoint = point;
            showLineDrawingHint("Click another point to complete the line");
            return;
        } else {
            // Second click: complete the line
            const lineType = document.querySelector('.line-type-btn.active')?.dataset.lineType || 'trend';
            const lineColors = { trend: "#00d4ff", support: "#22c55e", resistance: "#ef4444" };
            const label = document.getElementById("line-label-input")?.value.trim() || lineType.charAt(0).toUpperCase() + lineType.slice(1);

            addLine(currentTicker, {
                x0: lineStartPoint.date,
                y0: lineStartPoint.price,
                x1: point.date,
                y1: point.price,
                idx0: lineStartPoint.index,
                idx1: point.index,
                label: label,
                lineType: lineType,
                color: lineColors[lineType] || "#00d4ff",
            });

            lineStartPoint = null;
            hideLineDrawingHint();
            drawAnnotationsOnChart();
            renderAnnotationList();
            return;
        }
    }

    // POINT ANNOTATION MODE
    document.getElementById("annotation-date").value = point.date;
    document.getElementById("annotation-price").value = "$" + point.price;
    document.getElementById("annotation-text").value = "";
    editingAnnotationId = null;

    const form = document.getElementById("annotation-form");
    form.classList.remove("hidden");
    document.getElementById("annotation-text").focus();
}

function showLineDrawingHint(msg) {
    let hint = document.getElementById("line-draw-hint");
    if (!hint) {
        hint = document.createElement("div");
        hint.id = "line-draw-hint";
        hint.className = "line-draw-hint";
        document.getElementById("chart-section")?.appendChild(hint);
    }
    hint.textContent = "📐 " + msg;
    hint.classList.remove("hidden");
}

function hideLineDrawingHint() {
    const hint = document.getElementById("line-draw-hint");
    if (hint) hint.classList.add("hidden");
}

/* ---- Chart.js plugin: draw lines on canvas ---- */
const lineAnnotationPlugin = {
    id: "lineAnnotations",
    afterDatasetsDraw(chart) {
        if (typeof currentTicker === "undefined" || !currentTicker) return;
        const lines = getTickerLines(currentTicker);
        if (lines.length === 0) return;

        const ctx = chart.ctx;
        const xScale = chart.scales.x;
        const yScale = chart.scales.y;
        const labels = chart.data.labels;

        lines.forEach(line => {
            const idx0 = labels.indexOf(line.x0);
            const idx1 = labels.indexOf(line.x1);
            if (idx0 === -1 || idx1 === -1) return;

            const px0 = xScale.getPixelForValue(idx0);
            const py0 = yScale.getPixelForValue(line.y0);
            const px1 = xScale.getPixelForValue(idx1);
            const py1 = yScale.getPixelForValue(line.y1);

            // Draw line
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(px0, py0);
            ctx.lineTo(px1, py1);
            ctx.strokeStyle = line.color || "#00d4ff";
            ctx.lineWidth = 2;
            if (line.lineType === "support" || line.lineType === "resistance") {
                ctx.setLineDash([8, 4]);
            }
            ctx.stroke();
            ctx.setLineDash([]);

            // Draw endpoints
            [{ x: px0, y: py0 }, { x: px1, y: py1 }].forEach(pt => {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
                ctx.fillStyle = line.color || "#00d4ff";
                ctx.fill();
            });

            // Draw label at midpoint
            const midX = (px0 + px1) / 2;
            const midY = (py0 + py1) / 2;
            ctx.font = "600 11px Inter, sans-serif";
            ctx.fillStyle = line.color || "#00d4ff";
            ctx.textAlign = "center";
            ctx.shadowColor = "rgba(0,0,0,0.6)";
            ctx.shadowBlur = 4;
            ctx.fillText(line.label, midX, midY - 10);
            ctx.shadowBlur = 0;
            ctx.restore();
        });
    }
};

// Register the plugin globally
if (typeof Chart !== "undefined") {
    Chart.register(lineAnnotationPlugin);
}

function drawAnnotationsOnChart() {
    if (typeof currentTicker === "undefined" || !currentTicker) return;
    if (typeof priceChart === "undefined" || !priceChart) return;

    const anns = getTickerAnnotations(currentTicker);
    const chart = priceChart;
    const labels = chart.data.labels;

    // Remove old annotation dataset if any
    const existingIdx = chart.data.datasets.findIndex(d => d.label === "Annotations");
    if (existingIdx !== -1) chart.data.datasets.splice(existingIdx, 1);

    if (anns.length > 0) {
        const annData = new Array(labels.length).fill(null);
        const annLabels = new Array(labels.length).fill("");

        anns.forEach(ann => {
            const idx = labels.indexOf(ann.date);
            if (idx !== -1) {
                annData[idx] = parseFloat(ann.price);
                annLabels[idx] = ann.text;
            }
        });

        chart.data.datasets.push({
            label: "Annotations",
            data: annData,
            borderColor: "transparent",
            backgroundColor: "#f59e0b",
            pointRadius: annData.map(v => v !== null ? 8 : 0),
            pointHoverRadius: 10,
            pointStyle: "triangle",
            pointBorderColor: "#f59e0b",
            pointBorderWidth: 2,
            showLine: false,
            _annLabels: annLabels,
        });

        chart.options.plugins.tooltip.callbacks.afterLabel = function(ctx) {
            if (ctx.dataset.label === "Annotations" && ctx.dataset._annLabels) {
                const lbl = ctx.dataset._annLabels[ctx.dataIndex];
                if (lbl) return "📝 " + lbl;
            }
            return "";
        };
    }

    // Lines are drawn by the plugin automatically
    chart.update();
}

function renderAnnotationList() {
    if (typeof currentTicker === "undefined" || !currentTicker) return;

    const anns = getTickerAnnotations(currentTicker);
    const lines = getTickerLines(currentTicker);
    const list = document.getElementById("annotation-list");
    const items = document.getElementById("annotation-items");

    if (anns.length === 0 && lines.length === 0) {
        list.classList.add("hidden");
        return;
    }

    list.classList.remove("hidden");
    const typeIcons = { note: "sticky-note", flag: "flag", alert: "alert-circle" };
    const lineTypeIcons = { trend: "trending-up", support: "arrow-down-circle", resistance: "arrow-up-circle" };

    let html = "";

    // Point annotations
    html += anns.map(a => `
        <div class="annotation-item" data-id="${a.id}">
            <div class="ann-item-left">
                <i data-lucide="${typeIcons[a.type] || 'sticky-note'}" class="ann-icon"></i>
                <div>
                    <div class="ann-item-date">${a.date} · $${a.price}</div>
                    <div class="ann-item-text">${a.text}</div>
                </div>
            </div>
            <button class="ann-delete" data-id="${a.id}" data-kind="point" title="Delete">
                <i data-lucide="x"></i>
            </button>
        </div>
    `).join("");

    // Line annotations
    html += lines.map(l => `
        <div class="annotation-item line-annotation-item" data-id="${l.id}">
            <div class="ann-item-left">
                <i data-lucide="${lineTypeIcons[l.lineType] || 'minus'}" class="ann-icon" style="color:${l.color}"></i>
                <div>
                    <div class="ann-item-date">${l.x0} → ${l.x1}</div>
                    <div class="ann-item-text">${l.label} <span class="ann-line-type">${l.lineType}</span></div>
                </div>
            </div>
            <button class="ann-delete" data-id="${l.id}" data-kind="line" title="Delete">
                <i data-lucide="x"></i>
            </button>
        </div>
    `).join("");

    items.innerHTML = html;

    // Delete handlers
    items.querySelectorAll(".ann-delete").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            const kind = btn.dataset.kind;
            if (kind === "line") deleteLine(currentTicker, id);
            else deleteAnnotation(currentTicker, id);
            renderAnnotationList();
            drawAnnotationsOnChart();
        });
    });

    if (window.lucide) lucide.createIcons();
}

function initAnnotations() {
    loadAnnotations();

    const toggle = document.getElementById("annotation-toggle");
    const form = document.getElementById("annotation-form");
    const closeBtn = document.getElementById("annotation-close");
    const saveBtn = document.getElementById("annotation-save");
    const clearAllBtn = document.getElementById("annotation-clear-all");
    const legend = document.getElementById("annotation-legend");

    toggle.addEventListener("click", () => {
        annotationMode = !annotationMode;
        toggle.classList.toggle("active", annotationMode);
        legend.style.display = annotationMode ? "flex" : "none";
        if (!annotationMode) {
            form.classList.add("hidden");
            lineDrawMode = false;
            lineStartPoint = null;
            hideLineDrawingHint();
        }
        if (annotationMode) renderAnnotationList();
    });

    closeBtn.addEventListener("click", () => form.classList.add("hidden"));

    // Type buttons (point annotations)
    document.querySelectorAll(".ann-type-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".ann-type-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            lineDrawMode = false;
            lineStartPoint = null;
            hideLineDrawingHint();
        });
    });

    // Line type buttons
    document.querySelectorAll(".line-type-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".line-type-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            lineDrawMode = true;
            lineStartPoint = null;
            document.querySelectorAll(".ann-type-btn").forEach(b => b.classList.remove("active"));
            showLineDrawingHint("Click the first point on the chart");
        });
    });

    saveBtn.addEventListener("click", () => {
        const date = document.getElementById("annotation-date").value;
        const price = document.getElementById("annotation-price").value.replace("$", "");
        const text = document.getElementById("annotation-text").value.trim();
        const type = document.querySelector(".ann-type-btn.active")?.dataset.type || "note";

        if (!text) { alert("Please enter a note."); return; }
        if (!currentTicker) return;

        addAnnotation(currentTicker, { date, price, text, type });
        form.classList.add("hidden");
        drawAnnotationsOnChart();
        renderAnnotationList();
    });

    clearAllBtn.addEventListener("click", () => {
        if (!currentTicker) return;
        if (confirm(`Clear all annotations & lines for ${currentTicker}?`)) {
            clearAnnotations(currentTicker);
            renderAnnotationList();
            drawAnnotationsOnChart();
        }
    });
}
