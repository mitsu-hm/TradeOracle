/* ============================================================= */
/*  Chart Annotations — localStorage-backed                        */
/* ============================================================= */

const ANN_STORAGE_KEY = "tradeoracle_annotations";
let annotationMode = false;
let annotations = {};
let editingAnnotationId = null;

function loadAnnotations() {
    try {
        const saved = localStorage.getItem(ANN_STORAGE_KEY);
        if (saved) annotations = JSON.parse(saved);
    } catch(e) { annotations = {}; }
}

function saveAnnotations() {
    try { localStorage.setItem(ANN_STORAGE_KEY, JSON.stringify(annotations)); }
    catch(e) { console.warn("Annotation save failed"); }
}

function getTickerAnnotations(ticker) {
    if (!ticker) return [];
    return annotations[ticker] || [];
}

function addAnnotation(ticker, ann) {
    if (!annotations[ticker]) annotations[ticker] = [];
    ann.id = "ann_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    ann.createdAt = new Date().toISOString();
    annotations[ticker].push(ann);
    saveAnnotations();
    return ann;
}

function deleteAnnotation(ticker, id) {
    if (!annotations[ticker]) return;
    annotations[ticker] = annotations[ticker].filter(a => a.id !== id);
    if (annotations[ticker].length === 0) delete annotations[ticker];
    saveAnnotations();
}

function clearAnnotations(ticker) {
    delete annotations[ticker];
    saveAnnotations();
}

/* ---- Chart click handler ---- */
function handleChartClick(event, elements, chart) {
    if (!annotationMode) return;
    if (!chart) chart = priceChart;
    if (!chart) return;

    const rect = chart.canvas.getBoundingClientRect();
    const x = event.native ? event.native.offsetX : (event.x - rect.left);
    const y = event.native ? event.native.offsetY : (event.y - rect.top);

    const xScale = chart.scales.x;
    const yScale = chart.scales.y;

    const xVal = xScale.getValueForPixel(x);
    const yVal = yScale.getValueForPixel(y);

    const labelIndex = Math.round(xVal);
    const labels = chart.data.labels;
    if (labelIndex < 0 || labelIndex >= labels.length) return;

    const dateStr = labels[labelIndex];
    const priceVal = yVal.toFixed(2);

    // Show annotation form
    document.getElementById("annotation-date").value = dateStr;
    document.getElementById("annotation-price").value = "$" + priceVal;
    document.getElementById("annotation-text").value = "";
    editingAnnotationId = null;

    const form = document.getElementById("annotation-form");
    form.classList.remove("hidden");
    document.getElementById("annotation-text").focus();
}

function drawAnnotationsOnChart() {
    if (typeof currentTicker === "undefined" || !currentTicker) return;
    if (typeof priceChart === "undefined" || !priceChart) return;

    const anns = getTickerAnnotations(currentTicker);
    if (anns.length === 0) return;

    const chart = priceChart;
    const labels = chart.data.labels;

    // Remove old annotation dataset if any
    const existingIdx = chart.data.datasets.findIndex(d => d.label === "Annotations");
    if (existingIdx !== -1) chart.data.datasets.splice(existingIdx, 1);

    // Create annotation points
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

    chart.update();
}

function renderAnnotationList() {
    if (typeof currentTicker === "undefined" || !currentTicker) return;

    const anns = getTickerAnnotations(currentTicker);
    const list = document.getElementById("annotation-list");
    const items = document.getElementById("annotation-items");

    if (anns.length === 0) {
        list.classList.add("hidden");
        return;
    }

    list.classList.remove("hidden");
    const typeIcons = { note: "sticky-note", flag: "flag", alert: "alert-circle" };

    items.innerHTML = anns.map(a => `
        <div class="annotation-item" data-id="${a.id}">
            <div class="ann-item-left">
                <i data-lucide="${typeIcons[a.type] || 'sticky-note'}" class="ann-icon"></i>
                <div>
                    <div class="ann-item-date">${a.date} · $${a.price}</div>
                    <div class="ann-item-text">${a.text}</div>
                </div>
            </div>
            <button class="ann-delete" data-id="${a.id}" title="Delete">
                <i data-lucide="x"></i>
            </button>
        </div>
    `).join("");

    // Delete handlers
    items.querySelectorAll(".ann-delete").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            deleteAnnotation(currentTicker, id);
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
        if (!annotationMode) form.classList.add("hidden");
        if (annotationMode) renderAnnotationList();
    });

    closeBtn.addEventListener("click", () => form.classList.add("hidden"));

    // Type buttons
    document.querySelectorAll(".ann-type-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".ann-type-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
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
        if (confirm(`Clear all annotations for ${currentTicker}?`)) {
            clearAnnotations(currentTicker);
            renderAnnotationList();
            drawAnnotationsOnChart();
        }
    });
}
