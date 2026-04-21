const chartEl = document.getElementById("chart");
const stabilityChartEl = document.getElementById("stabilityChart");
const stabilityMetricsEl = document.getElementById("stabilityMetrics");
const statusEl = document.getElementById("status");
const predictBtn = document.getElementById("predictBtn");
const startInput = document.getElementById("startDate");
const endInput = document.getElementById("endDate");
const currencySelect = document.getElementById("currencySelect");
const newsStartInput = document.getElementById("newsStartDate");
const newsEndInput = document.getElementById("newsEndDate");
const newsBtn = document.getElementById("newsBtn");
const newsStatusEl = document.getElementById("newsStatus");
const newsListEl = document.getElementById("newsList");

let historyData = [];
let forecastData = [];
let stabilityData = [];
let showForecastOnly = false;
let fxRates = { USD: 1 };
let selectedCurrency = "USD";
let stabilityMetricsRaw = { mae: null, rmse: null };

function activeRate() {
  return fxRates[selectedCurrency] || 1;
}

function toSelectedCurrency(v) {
  return v * activeRate();
}

function formatMoney(v) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: selectedCurrency,
    maximumFractionDigits: 2,
  }).format(v);
}

function setStatus(msg, type = "") {
  statusEl.textContent = msg;
  statusEl.className = `status ${type}`;
}

function setNewsStatus(msg, type = "") {
  newsStatusEl.textContent = msg;
  newsStatusEl.className = `status ${type}`;
}

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function updateMetrics(points) {
  const avgEl = document.getElementById("avgForecast");
  const minEl = document.getElementById("minForecast");
  const maxEl = document.getElementById("maxForecast");

  if (!points.length) {
    avgEl.textContent = "-";
    minEl.textContent = "-";
    maxEl.textContent = "-";
    return;
  }

  const vals = points.map((p) => p.predicted_close);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  avgEl.textContent = formatMoney(toSelectedCurrency(avg));
  minEl.textContent = formatMoney(toSelectedCurrency(Math.min(...vals)));
  maxEl.textContent = formatMoney(toSelectedCurrency(Math.max(...vals)));
}

function updateStabilityMetrics() {
  if (stabilityMetricsRaw.mae != null && stabilityMetricsRaw.rmse != null) {
    stabilityMetricsEl.textContent =
      `MAE: ${formatMoney(toSelectedCurrency(stabilityMetricsRaw.mae))} | ` +
      `RMSE: ${formatMoney(toSelectedCurrency(stabilityMetricsRaw.rmse))}`;
  } else {
    stabilityMetricsEl.textContent = "MAE/RMSE not available";
  }
}

function renderChart() {
  const traces = [];

  if (!showForecastOnly) {
    traces.push({
      x: historyData.map((p) => p.date),
      y: historyData.map((p) => toSelectedCurrency(p.close)),
      type: "scatter",
      mode: "lines",
      name: "Historical Close",
      line: { color: "#1c5d99", width: 2.3 },
    });
  }

  if (forecastData.length) {
    traces.push({
      x: forecastData.map((p) => p.date),
      y: forecastData.map((p) => toSelectedCurrency(p.upper)),
      type: "scatter",
      mode: "lines",
      line: { color: "rgba(209,81,45,0)" },
      showlegend: false,
      hoverinfo: "skip",
      name: "Upper",
    });

    traces.push({
      x: forecastData.map((p) => p.date),
      y: forecastData.map((p) => toSelectedCurrency(p.lower)),
      type: "scatter",
      mode: "lines",
      fill: "tonexty",
      fillcolor: "rgba(209,81,45,0.18)",
      line: { color: "rgba(209,81,45,0)" },
      name: "Confidence Band",
      hoverinfo: "skip",
    });

    traces.push({
      x: forecastData.map((p) => p.date),
      y: forecastData.map((p) => toSelectedCurrency(p.predicted_close)),
      type: "scatter",
      mode: "lines",
      name: "Forecast",
      line: { color: "#d1512d", width: 2.4, dash: "dot" },
    });
  }

  const layout = {
    margin: { l: 48, r: 24, t: 18, b: 42 },
    plot_bgcolor: "rgba(255,255,255,0.65)",
    paper_bgcolor: "rgba(255,255,255,0)",
    xaxis: {
      title: "Date",
      showgrid: true,
      gridcolor: "rgba(17, 33, 45, 0.08)",
    },
    yaxis: {
      title: `Price (${selectedCurrency})`,
      showgrid: true,
      gridcolor: "rgba(17, 33, 45, 0.08)",
    },
    legend: {
      orientation: "h",
      y: 1.08,
      x: 0,
      font: { size: 11 },
    },
    hovermode: "x unified",
  };

  Plotly.newPlot(chartEl, traces, layout, { responsive: true, displaylogo: false });
}

function renderStabilityChart() {
  const traces = [
    {
      x: stabilityData.map((p) => p.date),
      y: stabilityData.map((p) => toSelectedCurrency(p.actual_close)),
      type: "scatter",
      mode: "lines",
      name: "Actual Close",
      line: { color: "#1c5d99", width: 2.1 },
    },
    {
      x: stabilityData.map((p) => p.date),
      y: stabilityData.map((p) => toSelectedCurrency(p.predicted_close)),
      type: "scatter",
      mode: "lines",
      name: "Predicted Close",
      line: { color: "#1f8a70", width: 2, dash: "dot" },
    },
  ];

  const layout = {
    margin: { l: 48, r: 24, t: 16, b: 42 },
    plot_bgcolor: "rgba(255,255,255,0.65)",
    paper_bgcolor: "rgba(255,255,255,0)",
    xaxis: {
      title: "Date",
      showgrid: true,
      gridcolor: "rgba(17, 33, 45, 0.08)",
    },
    yaxis: {
      title: `Price (${selectedCurrency})`,
      showgrid: true,
      gridcolor: "rgba(17, 33, 45, 0.08)",
    },
    legend: {
      orientation: "h",
      y: 1.08,
      x: 0,
      font: { size: 11 },
    },
    hovermode: "x unified",
  };

  Plotly.newPlot(stabilityChartEl, traces, layout, { responsive: true, displaylogo: false });
}

async function loadHistory() {
  const res = await fetch("/api/history");
  if (!res.ok) throw new Error("Failed to load history");
  const data = await res.json();
  historyData = data.points;
  renderChart();
}

async function loadCurrencies() {
  const res = await fetch("/api/currencies");
  if (!res.ok) throw new Error("Failed to load currencies");

  const data = await res.json();
  fxRates = data.rates || { USD: 1 };

  const entries = Object.keys(fxRates).sort();
  currencySelect.innerHTML = entries
    .map((code) => `<option value="${code}">${code}</option>`)
    .join("");

  currencySelect.value = selectedCurrency;
}

async function loadStability() {
  const res = await fetch("/api/stability");
  if (!res.ok) throw new Error("Failed to load stability chart");

  const data = await res.json();
  stabilityData = data.points || [];
  stabilityMetricsRaw = data.metrics || { mae: null, rmse: null };

  updateStabilityMetrics();
  renderStabilityChart();
}

function renderNews(items) {
  if (!items.length) {
    newsListEl.innerHTML = `<div class="news-item"><p>No articles found in this date range.</p></div>`;
    return;
  }

  newsListEl.innerHTML = items
    .map((it) => {
      const title = escapeHtml(it.title || "Untitled");
      const desc = escapeHtml(it.description || "");
      const source = escapeHtml(it.source || "Unknown Source");
      const publishedAt = escapeHtml(it.published_at || "");
      const url = escapeHtml(it.url || "#");
      return `
        <article class="news-item">
          <h3><a href="${url}" target="_blank" rel="noopener noreferrer">${title}</a></h3>
          <p>${desc}</p>
          <p class="news-meta">${source} | ${publishedAt}</p>
        </article>
      `;
    })
    .join("");
}

async function loadNews() {
  const startDate = newsStartInput.value;
  const endDate = newsEndInput.value;

  if (!startDate || !endDate) {
    setNewsStatus("Please select both news dates.", "error");
    return;
  }

  newsBtn.disabled = true;
  newsBtn.textContent = "Loading...";
  setNewsStatus("Fetching Bitcoin news...", "ok");

  try {
    const url =
      `/api/news?start_date=${encodeURIComponent(startDate)}` +
      `&end_date=${encodeURIComponent(endDate)}&limit=12`;
    const res = await fetch(url);
    const payload = await res.json();

    if (!res.ok) {
      throw new Error(payload.detail || "Failed to load news");
    }

    renderNews(payload.articles || []);
    if (payload.warning) {
      setNewsStatus(`${payload.warning}. Loaded ${payload.count || 0} article(s).`, "error");
    } else {
      setNewsStatus(`Loaded ${payload.count || 0} article(s).`, "ok");
    }
  } catch (err) {
    setNewsStatus(err.message, "error");
    newsListEl.innerHTML = "";
  } finally {
    newsBtn.disabled = false;
    newsBtn.textContent = "Load News";
  }
}

async function loadForecast() {
  const startDate = startInput.value;
  const endDate = endInput.value;

  if (!startDate || !endDate) {
    setStatus("Please select both start and end dates.", "error");
    return;
  }

  predictBtn.disabled = true;
  predictBtn.textContent = "Predicting...";
  setStatus("Running forecast...", "ok");

  try {
    const url = `/api/predict?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`;
    const res = await fetch(url);
    const payload = await res.json();

    if (!res.ok) {
      throw new Error(payload.detail || "Prediction failed");
    }

    forecastData = payload.points;
    showForecastOnly = true;
    updateMetrics(forecastData);
    renderChart();
    setStatus(`Forecast generated for ${forecastData.length} day(s).`, "ok");
  } catch (err) {
    setStatus(err.message, "error");
    forecastData = [];
    showForecastOnly = false;
    updateMetrics(forecastData);
    renderChart();
  } finally {
    predictBtn.disabled = false;
    predictBtn.textContent = "Predict";
  }
}

predictBtn.addEventListener("click", loadForecast);
currencySelect.addEventListener("change", () => {
  selectedCurrency = currencySelect.value || "USD";
  updateMetrics(forecastData);
  updateStabilityMetrics();

  if (stabilityData.length) {
    renderStabilityChart();
  }
  renderChart();
});
newsBtn.addEventListener("click", loadNews);

window.addEventListener("DOMContentLoaded", async () => {
  try {
    const today = new Date();
    const weekAgo = new Date();
    weekAgo.setDate(today.getDate() - 7);
    newsStartInput.value = weekAgo.toISOString().split("T")[0];
    newsEndInput.value = today.toISOString().split("T")[0];

    setStatus("Loading historical data...", "ok");
    await loadCurrencies();
    await loadHistory();
    await loadStability();
    await loadNews();
    setStatus("Ready.", "ok");
  } catch (err) {
    setStatus(err.message, "error");
    stabilityMetricsEl.textContent = "Failed to load model stability chart";
    setNewsStatus("Failed to load news", "error");
  }
});
