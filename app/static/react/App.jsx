const { useEffect, useMemo, useRef, useState } = React;

function Sparkline({ values, stroke, fill }) {
  const width = 124;
  const height = 34;
  const safeValues = Array.isArray(values) && values.length ? values : [0, 0, 0, 0, 0];
  const min = Math.min(...safeValues);
  const max = Math.max(...safeValues);
  const range = max - min || 1;
  const points = safeValues.map((value, index) => {
    const x = (index / Math.max(safeValues.length - 1, 1)) * width;
    const y = height - ((value - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  });
  const areaPoints = [`0,${height}`, ...points, `${width},${height}`].join(" ");

  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <polyline className="sparkline-area" points={areaPoints} fill={fill} stroke="none" />
      <polyline className="sparkline-line" points={points.join(" ")} fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SkeletonBlock({ className = "" }) {
  return <div className={`skeleton ${className}`.trim()}></div>;
}

function timeAgoLabel(input) {
  if (!input) return "Unknown time";
  const then = new Date(input);
  if (Number.isNaN(then.getTime())) return input;
  const diffSeconds = Math.max(0, Math.floor((Date.now() - then.getTime()) / 1000));
  if (diffSeconds < 60) return `${diffSeconds || 1}s ago`;
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`;
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`;
  if (diffSeconds < 604800) return `${Math.floor(diffSeconds / 86400)}d ago`;
  return then.toLocaleDateString();
}

window.App = function App() {
  const initial = window.__INITIAL_STATE__ || {};
  const { Header, AuthModal, NewsSection, Footer } = window.AppComponents || {};

  const [startDate, setStartDate] = useState(initial.default_start || "");
  const [endDate, setEndDate] = useState(initial.default_end || "");
  const [status, setStatus] = useState({ msg: "Loading...", type: "ok" });

  const [historyData, setHistoryData] = useState([]);
  const [forecastData, setForecastData] = useState([]);
  const [showForecastOnly, setShowForecastOnly] = useState(false);

  const [fxRates, setFxRates] = useState({ USD: 1 });
  const [currency, setCurrency] = useState("USD");

  const [stabilityData, setStabilityData] = useState([]);
  const [stabilityMetrics, setStabilityMetrics] = useState({ mae: null, rmse: null });
  const [modelComparison, setModelComparison] = useState(null);
  const [modelStatus, setModelStatus] = useState({ msg: "Loading model comparison...", type: "ok" });

  const [bootLoading, setBootLoading] = useState(true);
  const [modelLoading, setModelLoading] = useState(true);
  const [predicting, setPredicting] = useState(false);
  const [loadingNews, setLoadingNews] = useState(false);

  const today = useMemo(() => new Date(), []);
  const [newsStartDate, setNewsStartDate] = useState("");
  const [newsEndDate, setNewsEndDate] = useState("");
  const [newsStatus, setNewsStatus] = useState({ msg: "", type: "" });
  const [news, setNews] = useState([]);

  const [authMode, setAuthMode] = useState(null);
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authStatus, setAuthStatus] = useState({ msg: "", type: "" });
  const [authLoading, setAuthLoading] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [authToken, setAuthToken] = useState(localStorage.getItem("auth_token") || "");
  const [profileOpen, setProfileOpen] = useState(false);

  const [activeSection, setActiveSection] = useState("forecast");
  const [forecastVisibility, setForecastVisibility] = useState({
    historical: true,
    prediction: true,
    band: true,
  });
  const [comparisonVisibility, setComparisonVisibility] = useState({
    Actual: true,
  });

  const chartRef = useRef(null);
  const stabilityChartRef = useRef(null);
  const modelChartRef = useRef(null);
  const profileMenuRef = useRef(null);

  const activeRate = fxRates[currency] || 1;
  const toCurrency = (value) => Number(value || 0) * activeRate;
  const money = (value) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value || 0);

  const comparisonModels = modelComparison?.models || [];
  const availableComparisonModels = comparisonModels.filter((model) => model.status === "available");
  const bestModelName = modelComparison?.best_model || null;
  const chartPalette = {
    primary: "#00F2FE",
    secondary: "#7000FF",
    success: "#00C853",
    warning: "#FFD600",
    ink: "#F3F7FF",
    muted: "#8DA1BB",
    grid: "rgba(255, 255, 255, 0.08)",
    cyanArea: "rgba(0, 242, 254, 0.16)",
    cyanAreaSoft: "rgba(0, 242, 254, 0.08)",
    purpleArea: "rgba(112, 0, 255, 0.14)",
    band: "rgba(112, 0, 255, 0.10)",
    transparentCyan: "rgba(0, 242, 254, 0)",
    transparentPurple: "rgba(112, 0, 255, 0)",
  };

  const forecastMetrics = useMemo(() => {
    if (forecastData.length) {
      const values = forecastData.map((point) => point.predicted_close);
      return {
        avg: money(toCurrency(values.reduce((sum, value) => sum + value, 0) / values.length)),
        min: money(toCurrency(Math.min(...values))),
        max: money(toCurrency(Math.max(...values))),
      };
    }

    const fallback = historyData.slice(-30).map((point) => point.close);
    if (!fallback.length) return { avg: "-", min: "-", max: "-" };
    return {
      avg: money(toCurrency(fallback.reduce((sum, value) => sum + value, 0) / fallback.length)),
      min: money(toCurrency(Math.min(...fallback))),
      max: money(toCurrency(Math.max(...fallback))),
    };
  }, [forecastData, historyData, currency, activeRate]);

  const metricTrendSets = useMemo(() => {
    if (forecastData.length) {
      return {
        avg: forecastData.map((point) => point.predicted_close),
        min: forecastData.map((point) => point.lower),
        max: forecastData.map((point) => point.upper),
      };
    }

    const fallback = historyData.slice(-24).map((point) => point.close);
    return {
      avg: fallback,
      min: fallback.map((value, index) => value * (0.985 + ((index % 4) * 0.0025))),
      max: fallback.map((value, index) => value * (1.01 + ((index % 5) * 0.002))),
    };
  }, [forecastData, historyData]);

  const forecastRangeSummary = useMemo(() => {
    if (!forecastData.length) {
      return { min: "-", max: "-", avg: "-", start: "-", end: "-" };
    }

    const lowerValues = forecastData.map((point) => point.lower);
    const upperValues = forecastData.map((point) => point.upper);
    const predictedValues = forecastData.map((point) => point.predicted_close);

    return {
      min: money(toCurrency(Math.min(...lowerValues))),
      max: money(toCurrency(Math.max(...upperValues))),
      avg: money(toCurrency(predictedValues.reduce((sum, value) => sum + value, 0) / predictedValues.length)),
      start: forecastData[0]?.date || "-",
      end: forecastData[forecastData.length - 1]?.date || "-",
    };
  }, [forecastData, currency, activeRate]);

  const stabilityMetricsText = useMemo(() => {
    if (stabilityMetrics.mae == null || stabilityMetrics.rmse == null) return "Awaiting stability metrics";
    return `MAE ${money(toCurrency(stabilityMetrics.mae))}  RMSE ${money(toCurrency(stabilityMetrics.rmse))}`;
  }, [stabilityMetrics, currency, activeRate]);

  function formatMetric(value, type) {
    if (value == null || Number.isNaN(Number(value))) return "-";
    if (type === "money") return money(toCurrency(value));
    if (type === "percent") return `${Number(value).toFixed(2)}%`;
    return Number(value).toFixed(4);
  }

  function toggleForecastLayer(key) {
    setForecastVisibility((current) => ({ ...current, [key]: !current[key] }));
  }

  function toggleComparisonLayer(key) {
    setComparisonVisibility((current) => ({ ...current, [key]: !current[key] }));
  }

  function ensureAuthenticated(actionLabel) {
    if (authUser) return true;
    setStatus({ msg: `Please login to ${actionLabel}.`, type: "error" });
    openAuth("login");
    return false;
  }

  useEffect(() => {
    const weekAgo = new Date(today);
    weekAgo.setDate(today.getDate() - 7);
    setNewsStartDate(weekAgo.toISOString().split("T")[0]);
    setNewsEndDate(today.toISOString().split("T")[0]);
  }, [today]);

  useEffect(() => {
    (async () => {
      try {
        setBootLoading(true);
        setStatus({ msg: "Loading market data...", type: "ok" });
        await Promise.all([loadCurrencies(), loadHistory(), loadStability(), loadModelComparison()]);
        setStatus({ msg: "Dashboard ready.", type: "ok" });
      } catch (error) {
        setStatus({ msg: error.message || "Failed to load data", type: "error" });
      } finally {
        setBootLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!authToken) return;
    (async () => {
      try {
        const response = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.detail || "Session invalid");
        setAuthUser(payload.user || null);
      } catch {
        localStorage.removeItem("auth_token");
        setAuthToken("");
        setAuthUser(null);
      }
    })();
  }, [authToken]);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (!profileMenuRef.current) return;
      if (!profileMenuRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const sectionIds = ["forecast", "explanation", "stability", "comparison", "news"];
    const observers = [];

    sectionIds.forEach((sectionId) => {
      const element = document.getElementById(sectionId);
      if (!element) return;
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              setActiveSection(sectionId);
            }
          });
        },
        { rootMargin: "-30% 0px -55% 0px", threshold: 0.15 }
      );
      observer.observe(element);
      observers.push(observer);
    });

    return () => observers.forEach((observer) => observer.disconnect());
  }, [bootLoading]);

  useEffect(() => {
    if (!comparisonModels.length) return;
    setComparisonVisibility((current) => {
      const next = { Actual: current.Actual ?? true };
      comparisonModels.forEach((model) => {
        next[model.name] = current[model.name] ?? true;
      });
      return next;
    });
  }, [comparisonModels]);

  useEffect(() => {
    renderForecastChart();
  }, [historyData, forecastData, showForecastOnly, currency, activeRate, forecastVisibility, bootLoading]);

  useEffect(() => {
    renderStabilityChart();
  }, [stabilityData, currency, activeRate, bootLoading]);

  useEffect(() => {
    renderModelComparisonChart();
  }, [modelComparison, currency, activeRate, comparisonVisibility, modelLoading]);

  async function loadCurrencies() {
    const response = await fetch("/api/currencies");
    if (!response.ok) throw new Error("Failed to load currencies");
    const payload = await response.json();
    setFxRates(payload.rates || { USD: 1 });
  }

  async function loadHistory() {
    const response = await fetch("/api/history");
    if (!response.ok) throw new Error("Failed to load history");
    const payload = await response.json();
    setHistoryData(payload.points || []);
  }

  async function loadStability() {
    const response = await fetch("/api/stability");
    if (!response.ok) throw new Error("Failed to load stability");
    const payload = await response.json();
    setStabilityData(payload.points || []);
    setStabilityMetrics(payload.metrics || { mae: null, rmse: null });
  }

  async function loadModelComparison() {
    setModelLoading(true);
    setModelStatus({ msg: "Building leaderboard...", type: "ok" });
    const response = await fetch("/api/model-comparison");
    const payload = await response.json();
    if (!response.ok) {
      setModelStatus({ msg: payload.detail || "Failed to load model comparison", type: "error" });
      setModelLoading(false);
      throw new Error(payload.detail || "Failed to load model comparison");
    }

    setModelComparison(payload);
    const unavailable = (payload.models || []).filter((model) => model.status !== "available").length;
    setModelStatus({
      msg: unavailable
        ? `Loaded comparison. ${unavailable} model(s) still need optional ML dependencies.`
        : `Leaderboard ready. Best performer: ${payload.best_model || "-"}.`,
      type: unavailable ? "error" : "ok",
    });
    setModelLoading(false);
  }

  async function handlePredict() {
    if (!ensureAuthenticated("use predictions")) return;
    if (!startDate || !endDate) {
      setStatus({ msg: "Please select both start and end dates.", type: "error" });
      return;
    }

    setPredicting(true);
    setStatus({ msg: "Generating prediction curve...", type: "ok" });

    try {
      const url = `/api/predict?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`;
      const response = await fetch(url);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Prediction failed");
      setForecastData(payload.points || []);
      setShowForecastOnly(false);
      setStatus({ msg: `Forecast generated for ${(payload.points || []).length} day(s).`, type: "ok" });
    } catch (error) {
      setForecastData([]);
      setStatus({ msg: error.message || "Prediction failed", type: "error" });
    } finally {
      setPredicting(false);
    }
  }

  async function handleLoadNews() {
    if (!ensureAuthenticated("view news")) return;
    if (!newsStartDate || !newsEndDate) {
      setNewsStatus({ msg: "Please select both news dates.", type: "error" });
      return;
    }

    setLoadingNews(true);
    setNewsStatus({ msg: "Fetching market headlines...", type: "ok" });

    try {
      const url = `/api/news?start_date=${encodeURIComponent(newsStartDate)}&end_date=${encodeURIComponent(newsEndDate)}&limit=12`;
      const response = await fetch(url);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Failed to load news");
      setNews(payload.articles || []);
      setNewsStatus({
        msg: payload.warning
          ? `${payload.warning}. Loaded ${payload.count || 0} article(s).`
          : `Loaded ${payload.count || 0} article(s).`,
        type: payload.warning ? "error" : "ok",
      });
    } catch (error) {
      setNews([]);
      setNewsStatus({ msg: error.message || "Failed to load news", type: "error" });
    } finally {
      setLoadingNews(false);
    }
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthStatus({ msg: "", type: "" });

    try {
      const endpoint = authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const body =
        authMode === "signup"
          ? { name: authForm.name, email: authForm.email, password: authForm.password }
          : { email: authForm.email, password: authForm.password };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Authentication failed");

      setAuthToken(payload.token);
      localStorage.setItem("auth_token", payload.token);
      setAuthUser(payload.user || null);
      setAuthStatus({ msg: "Authenticated successfully.", type: "ok" });
      setAuthMode(null);
      setAuthForm({ name: "", email: "", password: "" });
    } catch (error) {
      setAuthStatus({ msg: error.message || "Authentication failed", type: "error" });
    } finally {
      setAuthLoading(false);
    }
  }

  function openAuth(mode) {
    setAuthMode(mode);
    setAuthStatus({ msg: "", type: "" });
    setAuthForm({ name: "", email: "", password: "" });
  }

  function logout() {
    localStorage.removeItem("auth_token");
    setAuthToken("");
    setAuthUser(null);
    setAuthMode(null);
    setProfileOpen(false);
  }

  function openSettings() {
    setProfileOpen(false);
    setStatus({ msg: "Settings panel can be added next.", type: "ok" });
  }

  function navigateToSection(sectionId) {
    setActiveSection(sectionId);
    const element = document.getElementById(sectionId);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderForecastChart() {
    if (!chartRef.current || bootLoading) return;

    const traces = [];
    const hoverlabel = {
      bgcolor: "#0E1522",
      bordercolor: chartPalette.primary,
      font: { color: "#F3F7FF", family: "Manrope, sans-serif" },
    };

    if (forecastData.length && forecastVisibility.band) {
      traces.push({
        x: forecastData.map((point) => point.date),
        y: forecastData.map((point) => toCurrency(point.upper)),
        type: "scatter",
        mode: "lines",
        line: { color: chartPalette.transparentPurple, shape: "spline", smoothing: 1.05 },
        showlegend: false,
        hoverinfo: "skip",
      });
      traces.push({
        x: forecastData.map((point) => point.date),
        y: forecastData.map((point) => toCurrency(point.lower)),
        type: "scatter",
        mode: "lines",
        fill: "tonexty",
        fillcolor: chartPalette.band,
        line: { color: chartPalette.transparentPurple, shape: "spline", smoothing: 1.05 },
        name: "Confidence",
        hoverinfo: "skip",
      });
    }

    if (forecastData.length && forecastVisibility.prediction) {
      traces.push({
        x: forecastData.map((point) => point.date),
        y: forecastData.map((point) => toCurrency(point.predicted_close)),
        type: "scatter",
        mode: "lines",
        name: "Prediction",
        line: { color: chartPalette.secondary, width: 2.6, shape: "spline", smoothing: 1.05 },
        hoverlabel: { ...hoverlabel, bordercolor: chartPalette.secondary },
      });
    }

    const yValues = forecastData.length
      ? [
          ...forecastData.map((point) => toCurrency(point.lower)),
          ...forecastData.map((point) => toCurrency(point.upper)),
        ]
      : [];
    const minY = yValues.length ? Math.min(...yValues) : 0;
    const maxY = yValues.length ? Math.max(...yValues) : 1;
    const padding = yValues.length ? (maxY - minY || 1) * 0.12 : 1;

    Plotly.newPlot(
      chartRef.current,
      traces,
      {
        margin: { l: 56, r: 20, t: 12, b: 42 },
        plot_bgcolor: "rgba(9, 14, 23, 0.36)",
        paper_bgcolor: "rgba(0,0,0,0)",
        font: { color: chartPalette.muted, family: "Manrope, sans-serif" },
        hovermode: "x unified",
        hoverlabel,
        xaxis: {
          title: "Date",
          showgrid: false,
          zeroline: false,
          color: chartPalette.muted,
        },
        yaxis: {
          title: `Price (${currency})`,
          showgrid: true,
          gridcolor: chartPalette.grid,
          gridwidth: 1,
          zeroline: false,
          color: chartPalette.muted,
          range: yValues.length ? [minY - padding, maxY + padding] : undefined,
        },
        legend: { orientation: "h", y: 1.05, x: 0, bgcolor: "rgba(0,0,0,0)" },
        annotations: forecastData.length
          ? []
          : [
              {
                x: 0.5,
                y: 0.5,
                xref: "paper",
                yref: "paper",
                text: "Run a prediction to view the forecast line and min/max confidence band.",
                showarrow: false,
                font: { color: chartPalette.muted, size: 14 },
              },
            ],
      },
      { responsive: true, displaylogo: false }
    );
  }

  function renderStabilityChart() {
    if (!stabilityChartRef.current || bootLoading) return;

    Plotly.newPlot(
      stabilityChartRef.current,
      [
        {
          x: stabilityData.map((point) => point.date),
          y: stabilityData.map((point) => toCurrency(point.actual_close)),
          type: "scatter",
          mode: "lines",
          name: "Actual",
          line: { color: chartPalette.primary, width: 2.2, shape: "spline", smoothing: 1.02 },
          hoverlabel: {
            bgcolor: "#0E1522",
            bordercolor: chartPalette.primary,
            font: { color: "#F3F7FF", family: "Manrope, sans-serif" },
          },
        },
        {
          x: stabilityData.map((point) => point.date),
          y: stabilityData.map((point) => toCurrency(point.predicted_close)),
          type: "scatter",
          mode: "lines",
          name: "Predicted",
          line: { color: chartPalette.secondary, width: 2.2, shape: "spline", smoothing: 1.02 },
          hoverlabel: {
            bgcolor: "#0E1522",
            bordercolor: chartPalette.secondary,
            font: { color: "#F3F7FF", family: "Manrope, sans-serif" },
          },
        },
      ],
      {
        margin: { l: 56, r: 20, t: 12, b: 42 },
        plot_bgcolor: "rgba(9, 14, 23, 0.36)",
        paper_bgcolor: "rgba(0,0,0,0)",
        font: { color: chartPalette.muted, family: "Manrope, sans-serif" },
        hovermode: "x unified",
        xaxis: { title: "Date", showgrid: false, zeroline: false, color: chartPalette.muted },
        yaxis: {
          title: `Price (${currency})`,
          showgrid: true,
          gridcolor: chartPalette.grid,
          zeroline: false,
          color: chartPalette.muted,
        },
        legend: { orientation: "h", y: 1.05, x: 0, bgcolor: "rgba(0,0,0,0)" },
      },
      { responsive: true, displaylogo: false }
    );
  }

  function renderModelComparisonChart() {
    if (!modelChartRef.current || !modelComparison || modelLoading) return;

    const traces = [];
    const firstAvailable = availableComparisonModels.find((model) => model.points.length);
    const colors = {
      Actual: chartPalette.primary,
      Prophet: chartPalette.warning,
      LSTM: chartPalette.secondary,
      GRU: chartPalette.success,
      XGBoost: "#FF8A65",
      Ensemble: "#FFFFFF",
    };

    if (firstAvailable && comparisonVisibility.Actual) {
      traces.push({
        x: firstAvailable.points.map((point) => point.date),
        y: firstAvailable.points.map((point) => toCurrency(point.actual)),
        type: "scatter",
        mode: "lines",
        name: "Actual",
        line: { color: colors.Actual, width: 2.4, shape: "spline", smoothing: 1.02 },
      });
    }

    availableComparisonModels.forEach((model) => {
      if (!comparisonVisibility[model.name]) return;
      traces.push({
        x: model.points.map((point) => point.date),
        y: model.points.map((point) => toCurrency(point.predicted)),
        type: "scatter",
        mode: "lines",
        name: model.name,
        line: {
          color: colors[model.name] || "#C6D5E6",
          width: model.name === "Ensemble" ? 2.6 : 1.9,
          dash: model.name === "Ensemble" ? "solid" : "dot",
          shape: "spline",
          smoothing: 1.02,
        },
      });
    });

    Plotly.newPlot(
      modelChartRef.current,
      traces,
      {
        margin: { l: 56, r: 20, t: 12, b: 42 },
        plot_bgcolor: "rgba(9, 14, 23, 0.36)",
        paper_bgcolor: "rgba(0,0,0,0)",
        font: { color: chartPalette.muted, family: "Manrope, sans-serif" },
        hovermode: "x unified",
        hoverlabel: {
          bgcolor: "#0E1522",
          bordercolor: chartPalette.primary,
          font: { color: "#F3F7FF", family: "Manrope, sans-serif" },
        },
        xaxis: { title: "Date", showgrid: false, zeroline: false, color: chartPalette.muted },
        yaxis: {
          title: `Price (${currency})`,
          showgrid: true,
          gridcolor: chartPalette.grid,
          zeroline: false,
          color: chartPalette.muted,
        },
        legend: { orientation: "h", y: 1.05, x: 0, bgcolor: "rgba(0,0,0,0)" },
      },
      { responsive: true, displaylogo: false }
    );
  }

  const forecastPills = [
    { key: "prediction", label: "Forecast", tone: "purple" },
    { key: "band", label: "Confidence Band", tone: "glass" },
  ];

  const comparisonPills = [
    { key: "Actual", label: "Actual", tone: "cyan" },
    ...availableComparisonModels.map((model) => ({
      key: model.name,
      label: model.name,
      tone: model.name === "Prophet" ? "warning" : model.name === "LSTM" ? "purple" : model.name === "GRU" ? "success" : "glass",
    })),
  ];

  return (
    <>
      <div className="bg-orb bg-orb-cyan"></div>
      <div className="bg-orb bg-orb-purple"></div>

      <Header
        authUser={authUser}
        profileOpen={profileOpen}
        profileMenuRef={profileMenuRef}
        activeSection={activeSection}
        onNavigate={navigateToSection}
        onToggleProfile={() => setProfileOpen((value) => !value)}
        onLoginClick={() => openAuth("login")}
        onSignupClick={() => openAuth("signup")}
        onLogout={logout}
        onSettings={openSettings}
      />

      <AuthModal
        authMode={authMode}
        authForm={authForm}
        authStatus={authStatus}
        authLoading={authLoading}
        onClose={() => setAuthMode(null)}
        onSubmit={handleAuthSubmit}
        onSwitchMode={() => setAuthMode(authMode === "signup" ? "login" : "signup")}
        onUpdateName={(event) => setAuthForm((state) => ({ ...state, name: event.target.value }))}
        onUpdateEmail={(event) => setAuthForm((state) => ({ ...state, email: event.target.value }))}
        onUpdatePassword={(event) => setAuthForm((state) => ({ ...state, password: event.target.value }))}
      />

      <main className="container dashboard-shell">
        <section className="hero card glow-card">
          <div>
            <p className="eyebrow">Model 7</p>
            <h1>Bitcoin Price Prediction</h1>
            <p className="hero-copy">Interactive history chart, future prediction by date range, and model performance insights.</p>
          </div>
          <div className="meta">
            <span>Last historical date</span>
            <strong className="mono">{initial.last_history_date || "-"}</strong>
          </div>
        </section>

        <section className="controls card">
          <div className="field">
            <label>Start Date</label>
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </div>
          <div className="field">
            <label>End Date</label>
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </div>
          <div className="field field-compact">
            <label>Currency</label>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {Object.keys(fxRates).sort().map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <button className="action-button" onClick={handlePredict} disabled={predicting}>
            {predicting ? "Building Forecast..." : "Predict"}
          </button>
          <p className={`status ${status.type}`}>{status.msg}</p>
        </section>

        <section className="metrics">
          <article className="card metric-card">
            <div>
              <span className="metric-label">Average Forecast</span>
              <strong className="mono">{forecastMetrics.avg}</strong>
            </div>
            <Sparkline values={metricTrendSets.avg} stroke="#00F2FE" fill="rgba(0,242,254,0.12)" />
          </article>
          <article className="card metric-card">
            <div>
              <span className="metric-label">Min Forecast</span>
              <strong className="mono">{forecastMetrics.min}</strong>
            </div>
            <Sparkline values={metricTrendSets.min} stroke="#00C853" fill="rgba(0,200,83,0.12)" />
          </article>
          <article className="card metric-card">
            <div>
              <span className="metric-label">Max Forecast</span>
              <strong className="mono">{forecastMetrics.max}</strong>
            </div>
            <Sparkline values={metricTrendSets.max} stroke="#FFD600" fill="rgba(255,214,0,0.12)" />
          </article>
        </section>

        <section id="explanation" className="card explanation-wrap">
          <div className="section-header">
            <div>
              <h2>Forecast Explanation</h2>
            </div>
            <p className="muted">How to read the output</p>
          </div>
          <div className="explanation-grid">
            <article className="glass-tile">
              <h3>Prediction Line</h3>
              <p>The neon line tracks the model's expected Bitcoin close for each selected future date.</p>
            </article>
            <article className="glass-tile">
              <h3>Confidence Band</h3>
              <p>The purple envelope marks the likely range around the forecast. Wider bands indicate more uncertainty.</p>
            </article>
            <article className="glass-tile">
              <h3>Model Stability</h3>
              <p>The historical chart compares actual prices against fitted values. Lower MAE and RMSE mean tighter historical tracking.</p>
            </article>
          </div>
        </section>

        <section id="forecast" className="card chart-wrap">
          <div className="section-header">
            <div>
              <h2>Main Price Chart</h2>
              <p className="muted">Forecast-only view focused on the minimum and maximum projected range</p>
            </div>
            <div className="pill-row">
              {forecastPills.map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  className={`pill-toggle pill-${pill.tone} ${forecastVisibility[pill.key] ? "active" : ""}`}
                  onClick={() => toggleForecastLayer(pill.key)}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
          <div className="forecast-range-grid">
            <article className="range-chip">
              <span>Minimum Range</span>
              <strong className="mono">{forecastRangeSummary.min}</strong>
            </article>
            <article className="range-chip">
              <span>Average Forecast</span>
              <strong className="mono">{forecastRangeSummary.avg}</strong>
            </article>
            <article className="range-chip">
              <span>Maximum Range</span>
              <strong className="mono">{forecastRangeSummary.max}</strong>
            </article>
            <article className="range-chip">
              <span>Forecast Window</span>
              <strong className="mono">{forecastRangeSummary.start} to {forecastRangeSummary.end}</strong>
            </article>
          </div>
          {bootLoading ? <SkeletonBlock className="skeleton-chart" /> : <div ref={chartRef} id="chart"></div>}
        </section>

        <section id="stability" className="card chart-wrap">
          <div className="section-header">
            <div>
              <h2>Model Stability (Historical)</h2>
              <p className="muted mono">{stabilityMetricsText}</p>
            </div>
          </div>
          {bootLoading ? <SkeletonBlock className="skeleton-chart compact" /> : <div ref={stabilityChartRef} id="stabilityChart"></div>}
        </section>

        <section id="comparison" className="card comparison-wrap">
          <div className="section-header">
            <div>
              <h2>Model Comparison</h2>
              <p className="muted">
                {modelComparison
                  ? `${modelComparison.dataset.split} | ${modelComparison.dataset.date_start} to ${modelComparison.dataset.date_end}`
                  : "Test-set metrics"}
              </p>
            </div>
            <p className={`status inline-status ${modelStatus.type}`}>{modelStatus.msg}</p>
          </div>

          <div className="comparison-grid">
            {(modelLoading ? new Array(5).fill(null) : comparisonModels).map((model, index) =>
              model ? (
                <article className={`comparison-card ${model.name === bestModelName ? "best" : ""}`} key={model.name}>
                  <div className="comparison-card-top">
                    <span>{model.type}</span>
                    {model.name === bestModelName ? <span className="best-badge">★ Best Performer</span> : null}
                  </div>
                  <h3>{model.name}</h3>
                  {model.status === "available" ? (
                    <>
                      <strong className="mono">{formatMetric(model.metrics.mape, "percent")} MAPE</strong>
                      <p className="mono">
                        MAE {formatMetric(model.metrics.mae, "money")}  RMSE {formatMetric(model.metrics.rmse, "money")}
                      </p>
                    </>
                  ) : (
                    <p>{model.note}</p>
                  )}
                </article>
              ) : (
                <SkeletonBlock key={`comparison-skeleton-${index}`} className="skeleton-card" />
              )
            )}
          </div>

          <div className="comparison-table-wrap">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>MAE</th>
                  <th>RMSE</th>
                  <th>MAPE</th>
                  <th>R2</th>
                </tr>
              </thead>
              <tbody>
                {modelLoading ? (
                  <tr>
                    <td colSpan="5">
                      <SkeletonBlock className="skeleton-row" />
                    </td>
                  </tr>
                ) : (
                  comparisonModels.map((model) => (
                    <tr key={model.name}>
                      <td>{model.name}</td>
                      <td className="mono">{formatMetric(model.metrics.mae, "money")}</td>
                      <td className="mono">{formatMetric(model.metrics.rmse, "money")}</td>
                      <td className="mono">{formatMetric(model.metrics.mape, "percent")}</td>
                      <td className="mono">{formatMetric(model.metrics.r2, "number")}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="pill-row comparison-pills">
            {comparisonPills.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`pill-toggle pill-${pill.tone} ${comparisonVisibility[pill.key] ? "active" : ""}`}
                onClick={() => toggleComparisonLayer(pill.key)}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {modelLoading ? <SkeletonBlock className="skeleton-chart compact" /> : <div ref={modelChartRef} id="modelComparisonChart"></div>}
        </section>

        <NewsSection
          newsStartDate={newsStartDate}
          newsEndDate={newsEndDate}
          loadingNews={loadingNews}
          newsStatus={newsStatus}
          news={news}
          formatTimeAgo={timeAgoLabel}
          onStartDateChange={(event) => setNewsStartDate(event.target.value)}
          onEndDateChange={(event) => setNewsEndDate(event.target.value)}
          onLoadNews={handleLoadNews}
        />
      </main>

      <Footer />
    </>
  );
};
