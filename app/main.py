from __future__ import annotations

import pickle
import math
from functools import lru_cache
from datetime import date, timedelta
from pathlib import Path
from typing import Optional
import json
import os
import re
import sys
import time
import warnings
import hmac
import base64
import hashlib
import sqlite3
from urllib.request import urlopen, Request as UrlRequest
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError

import pandas as pd
from fastapi import FastAPI, HTTPException, Query, Request, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DATA_PATH = BASE_DIR / "bitcoin.csv"
PROCESSED_DATA_PATH = BASE_DIR / "bitcoin_processed.csv"
PROPHET_MODEL_PATH = BASE_DIR / "prophet_model.pkl"
TEST_DATA_PATH = BASE_DIR / "bitcoin_test.csv"
SCALER_Y_PATH = BASE_DIR / "scaler_y.pkl"
LSTM_MODEL_PATH = BASE_DIR / "lstm_model.h5"
GRU_MODEL_PATH = BASE_DIR / "gru_model.h5"
XGB_MODEL_PATH = BASE_DIR / "xgb_model.json"
SEQUENCE_LEN = 60
MODEL_FEATURE_COLS = [
    "Open",
    "High",
    "Low",
    "Close",
    "Volume",
    "EMA_9",
    "EMA_21",
    "EMA_50",
    "SMA_20",
    "SMA_50",
    "RSI_14",
    "MACD",
    "MACD_Signal",
    "MACD_Hist",
    "BB_Mid",
    "BB_Upper",
    "BB_Lower",
    "BB_Width",
    "Daily_Return",
    "Price_Range",
    "Close_Lag_1",
    "Close_Lag_3",
    "Close_Lag_7",
    "Close_Lag_14",
]
FALLBACK_RATES = {
    "USD": 1.0,
    "INR": 83.0,
    "EUR": 0.92,
    "GBP": 0.78,
    "JPY": 150.0,
    "AUD": 1.52,
    "CAD": 1.36,
}
NEWSDATA_API_KEY = "pub_de1a1f8d2f0f4684b243c49643d4f772"
AUTH_DB_PATH = BASE_DIR / "auth_users.db"
AUTH_SECRET = os.getenv("AUTH_SECRET", "change-this-dev-secret")
AUTH_TTL_SECONDS = 7 * 24 * 60 * 60
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

app = FastAPI(title="Bitcoin Forecast Dashboard", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=BASE_DIR / "app" / "static"), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "app" / "templates"))


class SignupBody(BaseModel):
    name: str
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


def _init_auth_db():
    conn = sqlite3.connect(AUTH_DB_PATH)
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.commit()
    finally:
        conn.close()


def _hash_password(password: str, salt: Optional[bytes] = None) -> str:
    salt = salt or os.urandom(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"{salt.hex()}${derived.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, hash_hex = stored_hash.split("$", 1)
        expected = _hash_password(password, bytes.fromhex(salt_hex)).split("$", 1)[1]
        return hmac.compare_digest(hash_hex, expected)
    except Exception:
        return False


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("utf-8").rstrip("=")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _create_token(email: str, name: str) -> str:
    payload = {
        "sub": email,
        "name": name,
        "exp": int(time.time()) + AUTH_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    body = _b64url(raw)
    sig = hmac.new(AUTH_SECRET.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).digest()
    return f"{body}.{_b64url(sig)}"


def _decode_token(token: str) -> dict:
    try:
        body, sig = token.split(".", 1)
        expected = hmac.new(AUTH_SECRET.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).digest()
        provided = _b64url_decode(sig)
        if not hmac.compare_digest(provided, expected):
            raise ValueError("Invalid token signature")
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from exc


def _extract_bearer_token(authorization: Optional[str]) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing authorization header")
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(status_code=401, detail="Invalid authorization scheme")
    return parts[1].strip()


def _load_history() -> pd.DataFrame:
    if not RAW_DATA_PATH.exists():
        raise FileNotFoundError(f"Missing file: {RAW_DATA_PATH}")

    df = pd.read_csv(RAW_DATA_PATH)
    df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
    df = df.dropna(subset=["Date", "Close"]).sort_values("Date").reset_index(drop=True)
    return df[["Date", "Close"]]


def _install_numpy_pickle_aliases():
    try:
        import numpy as np
        import numpy.core
        import numpy.core.multiarray
        import numpy.core.numeric
        import numpy.core.umath

        sys.modules.setdefault("numpy._core", np.core)
        sys.modules.setdefault("numpy._core.multiarray", np.core.multiarray)
        sys.modules.setdefault("numpy._core.numeric", np.core.numeric)
        sys.modules.setdefault("numpy._core.umath", np.core.umath)
    except Exception:
        pass


def _load_prophet_model():
    if not PROPHET_MODEL_PATH.exists():
        raise FileNotFoundError(f"Missing file: {PROPHET_MODEL_PATH}")
    _install_numpy_pickle_aliases()
    with PROPHET_MODEL_PATH.open("rb") as f:
        return pickle.load(f)


def _load_test_data() -> pd.DataFrame:
    if not TEST_DATA_PATH.exists():
        raise FileNotFoundError(f"Missing file: {TEST_DATA_PATH}")

    df = pd.read_csv(TEST_DATA_PATH)
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    return df.dropna(subset=["Date", "Target"]).sort_values("Date").reset_index(drop=True)


def _load_processed_targets() -> pd.DataFrame:
    if not PROCESSED_DATA_PATH.exists():
        raise FileNotFoundError(f"Missing file: {PROCESSED_DATA_PATH}")

    df = pd.read_csv(PROCESSED_DATA_PATH, usecols=["Date", "Target"])
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    return df.dropna(subset=["Date", "Target"]).sort_values("Date").reset_index(drop=True)


def _actual_targets_for_dates(dates: list[str]) -> list[float]:
    processed = _load_processed_targets()
    targets_by_date = {
        row.Date.date().isoformat(): float(row.Target)
        for row in processed.itertuples(index=False)
    }
    return [targets_by_date[dt] for dt in dates]


@lru_cache(maxsize=1)
def _load_target_scaler():
    if not SCALER_Y_PATH.exists():
        raise FileNotFoundError(f"Missing file: {SCALER_Y_PATH}")

    _install_numpy_pickle_aliases()
    try:
        import joblib
        from sklearn.exceptions import InconsistentVersionWarning

        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", category=InconsistentVersionWarning)
            return joblib.load(SCALER_Y_PATH)
    except ImportError:
        with SCALER_Y_PATH.open("rb") as f:
            return pickle.load(f)


def _inverse_target(values) -> list[float]:
    scaler = _load_target_scaler()
    rows = [[float(v)] for v in values]
    return [float(row[0]) for row in scaler.inverse_transform(rows)]


def _create_sequences(values: list[list[float]], targets: list[float], seq_len: int):
    xs = []
    ys = []
    for i in range(seq_len, len(values)):
        xs.append(values[i - seq_len : i])
        ys.append(targets[i])
    return xs, ys


def _finite_pairs(actual: list[float], predicted: list[float]) -> list[tuple[float, float]]:
    return [
        (float(a), float(p))
        for a, p in zip(actual, predicted)
        if math.isfinite(float(a)) and math.isfinite(float(p))
    ]


def _metrics(actual: list[float], predicted: list[float]) -> dict:
    pairs = _finite_pairs(actual, predicted)
    if not pairs:
        return {"mae": None, "rmse": None, "mape": None, "r2": None}

    abs_errors = [abs(a - p) for a, p in pairs]
    sq_errors = [(a - p) ** 2 for a, p in pairs]
    non_zero_pairs = [(a, p) for a, p in pairs if a != 0]
    actual_mean = sum(a for a, _ in pairs) / len(pairs)
    total_sq = sum((a - actual_mean) ** 2 for a, _ in pairs)
    residual_sq = sum(sq_errors)

    return {
        "mae": sum(abs_errors) / len(abs_errors),
        "rmse": (sum(sq_errors) / len(sq_errors)) ** 0.5,
        "mape": (
            sum(abs((a - p) / a) for a, p in non_zero_pairs) / len(non_zero_pairs) * 100
            if non_zero_pairs
            else None
        ),
        "r2": 1 - (residual_sq / total_sq) if total_sq else None,
    }


def _model_result(
    name: str,
    actual: list[float],
    predicted: list[float],
    dates: list[str],
    model_type: str,
    status: str = "available",
    note: Optional[str] = None,
) -> dict:
    aligned_len = min(len(actual), len(predicted), len(dates))
    actual = actual[:aligned_len]
    predicted = predicted[:aligned_len]
    dates = dates[:aligned_len]

    points = [
        {"date": dt, "actual": float(a), "predicted": float(p)}
        for dt, a, p in zip(dates[-120:], actual[-120:], predicted[-120:])
    ]

    return {
        "name": name,
        "type": model_type,
        "status": status,
        "note": note,
        "metrics": _metrics(actual, predicted),
        "points": points,
        "_actual": actual,
        "_predicted": predicted,
        "_dates": dates,
    }


def _unavailable_model_result(name: str, model_type: str, note: str) -> dict:
    return {
        "name": name,
        "type": model_type,
        "status": "unavailable",
        "note": note,
        "metrics": {"mae": None, "rmse": None, "mape": None, "r2": None},
        "points": [],
        "_actual": [],
        "_predicted": [],
        "_dates": [],
    }


def _prophet_comparison_result(test_df: pd.DataFrame, actual: list[float], dates: list[str]) -> dict:
    aligned = test_df.iloc[SEQUENCE_LEN:].copy()
    forecast = prophet_model.predict(pd.DataFrame({"ds": aligned["Date"]}))
    predicted = [float(v) for v in forecast["yhat"].tolist()]

    return _model_result("Prophet", actual, predicted, dates, "Time series")


def _xgboost_comparison_result(test_df: pd.DataFrame, actual: list[float], dates: list[str]) -> dict:
    if not XGB_MODEL_PATH.exists():
        return _unavailable_model_result("XGBoost", "Gradient boosting", "Missing xgb_model.json")

    try:
        from xgboost import XGBRegressor
    except Exception as exc:
        return _unavailable_model_result(
            "XGBoost",
            "Gradient boosting",
            f"Install or repair xgboost to calculate this model's metrics: {exc}",
        )

    try:
        model = XGBRegressor()
        model.load_model(str(XGB_MODEL_PATH))
        features = test_df[MODEL_FEATURE_COLS].iloc[SEQUENCE_LEN:]
        predicted_scaled = model.predict(features).flatten().tolist()
        predicted = _inverse_target(predicted_scaled)
        return _model_result("XGBoost", actual, predicted, dates, "Gradient boosting")
    except Exception as exc:
        return _unavailable_model_result("XGBoost", "Gradient boosting", f"Could not evaluate: {exc}")


def _build_recurrent_model(model_kind: str, input_shape):
    from tensorflow.keras.layers import GRU, LSTM, Dense, Dropout, Input
    from tensorflow.keras.models import Sequential

    recurrent_layer = LSTM if model_kind == "LSTM" else GRU
    return Sequential(
        [
            Input(shape=input_shape),
            recurrent_layer(128, return_sequences=True),
            Dropout(0.2),
            recurrent_layer(64, return_sequences=False),
            Dropout(0.2),
            Dense(32, activation="relu"),
            Dense(1),
        ]
    )


def _deep_learning_comparison_result(
    name: str,
    model_path: Path,
    test_sequences,
    actual: list[float],
    dates: list[str],
    model_type: str,
) -> dict:
    if not model_path.exists():
        return _unavailable_model_result(name, model_type, f"Missing {model_path.name}")

    try:
        from tensorflow.keras.models import load_model
        import numpy as np
    except Exception as exc:
        return _unavailable_model_result(
            name,
            model_type,
            f"Install or repair tensorflow to calculate this model's metrics: {exc}",
        )

    try:
        try:
            model = load_model(str(model_path), compile=False, safe_mode=False)
        except Exception:
            model = _build_recurrent_model(name, (SEQUENCE_LEN, len(MODEL_FEATURE_COLS)))
            model.load_weights(str(model_path))

        predicted_scaled = model.predict(np.array(test_sequences), verbose=0).flatten().tolist()
        predicted = _inverse_target(predicted_scaled)
        return _model_result(name, actual, predicted, dates, model_type)
    except Exception as exc:
        return _unavailable_model_result(name, model_type, f"Could not evaluate: {exc}")


history_df = _load_history()
prophet_model = _load_prophet_model()
last_history_date = history_df["Date"].max().date()
_init_auth_db()


@app.get("/", response_class=HTMLResponse)
def index(request: Request):
    return templates.TemplateResponse(
        request,
        "index.html",
        {
            "last_history_date": last_history_date.isoformat(),
            "default_start": (last_history_date + timedelta(days=1)).isoformat(),
            "default_end": (last_history_date + timedelta(days=30)).isoformat(),
        },
    )


@app.get("/api/metadata")
def metadata():
    return {
        "min_date": history_df["Date"].min().date().isoformat(),
        "max_date": last_history_date.isoformat(),
        "default_start": (last_history_date + timedelta(days=1)).isoformat(),
        "default_end": (last_history_date + timedelta(days=30)).isoformat(),
    }


@app.post("/api/auth/signup")
def auth_signup(body: SignupBody):
    name = body.name.strip()
    email = body.email.strip().lower()
    password = body.password

    if len(name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Invalid email format")
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    password_hash = _hash_password(password)
    conn = sqlite3.connect(AUTH_DB_PATH)
    try:
        conn.execute(
            "INSERT INTO users(name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (name, email, password_hash, int(time.time())),
        )
        conn.commit()
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="Email already registered") from exc
    finally:
        conn.close()

    token = _create_token(email=email, name=name)
    return {"token": token, "user": {"name": name, "email": email}}


@app.post("/api/auth/login")
def auth_login(body: LoginBody):
    email = body.email.strip().lower()
    password = body.password

    conn = sqlite3.connect(AUTH_DB_PATH)
    try:
        row = conn.execute(
            "SELECT name, email, password_hash FROM users WHERE email = ?",
            (email,),
        ).fetchone()
    finally:
        conn.close()

    if not row:
        raise HTTPException(status_code=401, detail="Invalid email or password")

    name, user_email, stored_hash = row
    if not _verify_password(password, stored_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    token = _create_token(email=user_email, name=name)
    return {"token": token, "user": {"name": name, "email": user_email}}


@app.get("/api/auth/me")
def auth_me(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    payload = _decode_token(token)
    return {"user": {"name": payload.get("name"), "email": payload.get("sub")}}


@app.get("/api/currencies")
def currencies():
    symbols = ",".join(FALLBACK_RATES.keys())
    params = urlencode({"from": "USD", "to": symbols})
    url = f"https://api.frankfurter.app/latest?{params}"

    rates = FALLBACK_RATES.copy()
    source = "fallback"

    try:
        with urlopen(url, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            remote_rates = payload.get("rates", {})
            for code in FALLBACK_RATES.keys():
                if code == "USD":
                    rates[code] = 1.0
                elif code in remote_rates:
                    rates[code] = float(remote_rates[code])
            source = "frankfurter"
    except Exception:
        # Keep fallback rates if live request fails.
        pass

    return {
        "base": "USD",
        "source": source,
        "rates": rates,
    }


@app.get("/api/news")
def news(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    limit: int = Query(default=10, ge=1, le=50),
):
    if start_date and end_date and end_date < start_date:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date")

    # NewsData free tier supports latest endpoint with max size 10.
    effective_limit = min(limit, 10)
    params = {
        "apikey": NEWSDATA_API_KEY,
        "q": "Bitcoin",
        "language": "en",
        "size": str(effective_limit),
    }
    warning = None
    payload = {"results": []}
    url = f"https://newsdata.io/api/1/latest?{urlencode(params)}"
    req = UrlRequest(
        url,
        headers={
            "User-Agent": "Model-7-BTC-Dashboard/1.0 (+https://localhost)",
            "Accept": "application/json",
            "X-ACCESS-KEY": NEWSDATA_API_KEY,
        },
    )
    try:
        with urlopen(req, timeout=15) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        if payload.get("status") == "error":
            warning = f"NewsData error: {payload.get('results', payload.get('message', 'unknown error'))}"
            payload = {"results": []}
    except HTTPError as exc:
        err_message = str(exc)
        try:
            err_payload = json.loads(exc.read().decode("utf-8"))
            err_message = err_payload.get("results") or err_payload.get("message") or err_message
        except Exception:
            pass
        warning = f"NewsData error: {err_message}"
        payload = {"results": []}
    except URLError as exc:
        warning = f"News network error: {exc.reason}"
        payload = {"results": []}
    except Exception as exc:
        warning = f"News provider error: {exc}"
        payload = {"results": []}

    items = payload.get("results", [])
    if start_date or end_date:
        # Free tier generally does not support date params in request for this flow.
        # Apply local filtering on returned latest articles.
        filtered = []
        for it in items:
            pub_raw = it.get("pubDate")
            if not pub_raw:
                continue
            try:
                pub_dt = pd.to_datetime(pub_raw, errors="coerce")
                if pd.isna(pub_dt):
                    continue
                pub_d = pub_dt.date()
            except Exception:
                continue
            if start_date and pub_d < start_date:
                continue
            if end_date and pub_d > end_date:
                continue
            filtered.append(it)
        items = filtered

    response = {
        "source": "newsdata",
        "count": len(items),
        "limit_used": effective_limit,
        "articles": [
            {
                "uuid": it.get("article_id") or it.get("link"),
                "title": it.get("title"),
                "description": it.get("description"),
                "url": it.get("link"),
                "image_url": it.get("image_url") or it.get("source_icon"),
                "source": it.get("source_name") or it.get("source_id"),
                "published_at": it.get("pubDate"),
            }
            for it in items
        ],
    }
    if (start_date or end_date) and not warning:
        warning = (
            "Date range applied locally on latest results because provider-side historical "
            "date filtering may require archive/paid access"
        )
    if warning:
        response["warning"] = warning
    return response


@app.get("/api/history")
def history(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
):
    df = history_df.copy()

    if start_date:
        df = df[df["Date"].dt.date >= start_date]
    if end_date:
        df = df[df["Date"].dt.date <= end_date]

    return {
        "points": [
            {"date": d.date().isoformat(), "close": float(c)}
            for d, c in zip(df["Date"], df["Close"])
        ]
    }


@app.get("/api/predict")
def predict(
    start_date: date = Query(...),
    end_date: date = Query(...),
):
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date")

    if start_date <= last_history_date:
        raise HTTPException(
            status_code=400,
            detail=f"start_date must be after historical last date {last_history_date.isoformat()}",
        )

    future_dates = pd.date_range(start=start_date, end=end_date, freq="D")
    if future_dates.empty:
        raise HTTPException(status_code=400, detail="No dates in selected range")

    future_df = pd.DataFrame({"ds": future_dates})

    try:
        forecast = prophet_model.predict(future_df)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {exc}") from exc

    return {
        "points": [
            {
                "date": row.ds.date().isoformat(),
                "predicted_close": float(row.yhat),
                "lower": float(row.yhat_lower),
                "upper": float(row.yhat_upper),
            }
            for row in forecast.itertuples(index=False)
        ]
    }


@app.get("/api/stability")
def stability():
    # Compare model-fitted values against actual historical close values.
    hist = history_df.copy().rename(columns={"Date": "ds", "Close": "actual_close"})

    try:
        fitted = prophet_model.predict(hist[["ds"]])[["ds", "yhat"]]
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Stability calculation failed: {exc}") from exc

    merged = hist.merge(fitted, on="ds", how="inner")
    merged["abs_err"] = (merged["actual_close"] - merged["yhat"]).abs()
    merged["sq_err"] = (merged["actual_close"] - merged["yhat"]) ** 2

    mae = float(merged["abs_err"].mean()) if not merged.empty else None
    rmse = float((merged["sq_err"].mean() ** 0.5)) if not merged.empty else None

    return {
        "metrics": {
            "mae": mae,
            "rmse": rmse,
        },
        "points": [
            {
                "date": row.ds.date().isoformat(),
                "actual_close": float(row.actual_close),
                "predicted_close": float(row.yhat),
            }
            for row in merged.itertuples(index=False)
        ],
    }


@app.get("/api/model-comparison")
def model_comparison():
    try:
        test_df = _load_test_data()
        if len(test_df) <= SEQUENCE_LEN:
            raise ValueError(f"Test data must have more than {SEQUENCE_LEN} rows")

        features = test_df[MODEL_FEATURE_COLS].values.tolist()
        targets = test_df["Target"].values.tolist()
        test_sequences, _ = _create_sequences(features, targets, SEQUENCE_LEN)
        dates = test_df["Date"].iloc[SEQUENCE_LEN:].dt.date.astype(str).tolist()
        actual = _actual_targets_for_dates(dates)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Model comparison failed: {exc}") from exc

    results = [
        _prophet_comparison_result(test_df, actual, dates),
        _deep_learning_comparison_result("LSTM", LSTM_MODEL_PATH, test_sequences, actual, dates, "Neural network"),
        _deep_learning_comparison_result("GRU", GRU_MODEL_PATH, test_sequences, actual, dates, "Neural network"),
        _xgboost_comparison_result(test_df, actual, dates),
    ]

    prediction_sets = [
        result
        for result in results
        if result["status"] == "available" and result["name"] in {"LSTM", "GRU", "XGBoost"}
    ]
    if len(prediction_sets) == 3:
        lstm_result, gru_result, xgb_result = prediction_sets
        ensemble_predicted = [
            0.35 * lstm + 0.35 * gru + 0.30 * xgb
            for lstm, gru, xgb in zip(
                lstm_result["_predicted"],
                gru_result["_predicted"],
                xgb_result["_predicted"],
            )
        ]
        results.append(
            _model_result("Ensemble", lstm_result["_actual"], ensemble_predicted, lstm_result["_dates"], "Weighted hybrid")
        )

    available_results = [result for result in results if result["status"] == "available"]
    best_by_mape = min(
        (
            result
            for result in available_results
            if result["metrics"]["mape"] is not None
        ),
        key=lambda result: result["metrics"]["mape"],
        default=None,
    )

    public_results = []
    for result in results:
        public_result = result.copy()
        public_result.pop("_actual", None)
        public_result.pop("_predicted", None)
        public_result.pop("_dates", None)
        public_results.append(public_result)

    return {
        "dataset": {
            "split": "bitcoin_test.csv",
            "sequence_len": SEQUENCE_LEN,
            "rows_evaluated": len(actual),
            "date_start": dates[0],
            "date_end": dates[-1],
        },
        "best_model": best_by_mape["name"] if best_by_mape else None,
        "models": public_results,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
