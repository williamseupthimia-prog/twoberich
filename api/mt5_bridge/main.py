import os
import time
import hmac
import threading
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="TWOBERICH MT5 Market Data Bridge",
    version="1.0.0",
    description="Receives market candles from an authorized MT5 Expert Advisor and serves them to TWOBERICH.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

INGEST_TOKEN = os.getenv("TWOBERICH_MT5_TOKEN", "")
MT4_INGEST_TOKEN = os.getenv("TWOBERICH_MT4_TOKEN", "") or INGEST_TOKEN
MAX_BARS = 2500
store: dict[str, dict[str, Any]] = {}
mt4_store: dict[str, dict[str, Any]] = {}
lock = threading.Lock()


def _clean_bar(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    try:
        bar = {
            "time": int(raw["time"]),
            "open": float(raw["open"]),
            "high": float(raw["high"]),
            "low": float(raw["low"]),
            "close": float(raw["close"]),
            "tick_volume": int(raw.get("tick_volume", 0)),
        }
    except (KeyError, TypeError, ValueError, OverflowError):
        return None

    values = (bar["open"], bar["high"], bar["low"], bar["close"])
    if bar["time"] <= 0 or not all(v == v and abs(v) != float("inf") for v in values):
        return None
    if bar["high"] < max(bar["open"], bar["close"]):
        return None
    if bar["low"] > min(bar["open"], bar["close"]):
        return None
    return bar


def _authorise(authorization: str | None) -> None:
    if not INGEST_TOKEN:
        raise HTTPException(status_code=503, detail="MT5 bridge ingestion is not configured.")
    expected = "Bearer " + INGEST_TOKEN
    if not authorization or not hmac.compare_digest(authorization.strip(), expected):
        raise HTTPException(status_code=401, detail="Invalid MT5 bridge token.")


@app.get("/")
def root():
    return {
        "service": "TWOBERICH MT5 bridge",
        "status": "online",
        "ingest": "/api/mt5/ingest",
        "market_data": "/api/mt5/market/{symbol}/{timeframe}",
    }


@app.get("/health")
def health():
    return {"ok": True, "service": "twoberich-mt5-bridge", "time": int(time.time())}


@app.post("/api/mt5/ingest")
def ingest(payload: dict[str, Any], authorization: str | None = Header(default=None)):
    _authorise(authorization)

    symbol = str(payload.get("symbol", "")).strip().upper()
    frames = payload.get("timeframes")
    if not symbol or len(symbol) > 32 or not isinstance(frames, dict):
        raise HTTPException(status_code=400, detail="Payload must contain a symbol and timeframes object.")

    accepted: dict[str, int] = {}
    need_full_history = False
    received_at = int(time.time())

    with lock:
        for timeframe, frame in frames.items():
            tf = str(timeframe).upper()
            if tf not in {"M1", "M5", "M15", "H1", "H4"} or not isinstance(frame, dict):
                continue

            raw_bars = frame.get("bars", [])
            if not isinstance(raw_bars, list):
                continue
            clean = [bar for bar in (_clean_bar(item) for item in raw_bars) if bar is not None]
            if not clean:
                continue

            key = symbol + "|" + tf
            full = bool(frame.get("full", False))
            current = store.get(key)
            if current is None and not full:
                need_full_history = True
            if full or current is None:
                merged = {bar["time"]: bar for bar in clean}
            else:
                merged = {bar["time"]: bar for bar in current.get("bars", [])}
                for bar in clean:
                    merged[bar["time"]] = bar

            ordered = [merged[t] for t in sorted(merged)][-MAX_BARS:]
            store[key] = {
                "symbol": symbol,
                "timeframe": tf,
                "bars": ordered,
                "bid": _safe_number(frame.get("bid")),
                "ask": _safe_number(frame.get("ask")),
                "last": _safe_number(frame.get("last")),
                "digits": int(frame.get("digits", 5) or 5),
                "point": _safe_number(frame.get("point")),
                "received_at": received_at,
                "source": "Deriv MT5 terminal",
            }
            accepted[tf] = len(clean)

    if not accepted:
        raise HTTPException(status_code=400, detail="No valid candle frames were received.")

    return {
        "ok": True,
        "symbol": symbol,
        "accepted": accepted,
        "received_at": received_at,
        "need_full_history": need_full_history,
    }


def _safe_number(value: Any) -> float | None:
    try:
        number = float(value)
        if number == number and abs(number) != float("inf"):
            return number
    except (TypeError, ValueError, OverflowError):
        pass
    return None


@app.get("/api/mt5/market/{symbol}/{timeframe}")
def market(symbol: str, timeframe: str):
    key = symbol.strip().upper() + "|" + timeframe.strip().upper()
    with lock:
        item = store.get(key)
        if item is None:
            raise HTTPException(status_code=404, detail="Waiting for MT5 terminal data for this symbol and timeframe.")
        result = dict(item)
        result["bars"] = list(item["bars"])

    age = max(0, int(time.time()) - int(result["received_at"]))
    result["age_seconds"] = age
    result["stale"] = age > 15
    return result


def _authorise_mt4(authorization: str | None) -> None:
    if not MT4_INGEST_TOKEN:
        raise HTTPException(status_code=503, detail="MT4 bridge ingestion is not configured.")
    expected = "Bearer " + MT4_INGEST_TOKEN
    if not authorization or not hmac.compare_digest(authorization.strip(), expected):
        raise HTTPException(status_code=401, detail="Invalid MT4 bridge token.")


@app.post("/api/mt4/ingest")
def ingest_mt4(payload: dict[str, Any], authorization: str | None = Header(default=None)):
    _authorise_mt4(authorization)

    symbol = str(payload.get("symbol", "")).strip().upper()
    frames = payload.get("timeframes")
    if not symbol or len(symbol) > 32 or not isinstance(frames, dict):
        raise HTTPException(status_code=400, detail="Payload must contain a symbol and timeframes object.")

    accepted: dict[str, int] = {}
    received_at = int(time.time())
    need_full_history = False

    with lock:
        for timeframe, frame in frames.items():
            tf = str(timeframe).upper()
            if tf not in {"M1", "M5", "M15", "H1", "H4"} or not isinstance(frame, dict):
                continue

            raw_bars = frame.get("bars", [])
            if not isinstance(raw_bars, list):
                continue
            clean_bars = [bar for bar in (_clean_bar(item) for item in raw_bars) if bar is not None]
            if not clean_bars:
                continue

            key = symbol + "|" + tf
            full = bool(frame.get("full", False))
            current = mt4_store.get(key)
            if current is None and not full:
                need_full_history = True

            if full or current is None:
                merged_bars = {bar["time"]: bar for bar in clean_bars}
                merged_indicators: dict[str, dict[str, Any]] = {}
            else:
                merged_bars = {bar["time"]: bar for bar in current.get("bars", [])}
                for bar in clean_bars:
                    merged_bars[bar["time"]] = bar
                merged_indicators = {
                    item["key"]: {
                        "name": item["name"],
                        "buffer": item["buffer"],
                        "values": {point["time"]: point for point in item.get("values", [])},
                    }
                    for item in current.get("indicators", [])
                }

            raw_indicators = frame.get("indicators", [])
            if isinstance(raw_indicators, list):
                for indicator in raw_indicators[:8]:
                    if not isinstance(indicator, dict):
                        continue
                    name = str(indicator.get("name", "")).strip()
                    try:
                        buffer = int(indicator.get("buffer", 0))
                    except (TypeError, ValueError):
                        continue
                    if not name or len(name) > 128 or buffer < 0 or buffer > 7:
                        continue
                    values = indicator.get("values", [])
                    if not isinstance(values, list):
                        continue

                    indicator_key = name + "|" + str(buffer)
                    existing = merged_indicators.get(indicator_key)
                    value_map = {} if full or existing is None else dict(existing["values"])
                    for raw_point in values:
                        if not isinstance(raw_point, dict):
                            continue
                        try:
                            point_time = int(raw_point["time"])
                            point_value = float(raw_point["value"])
                        except (KeyError, TypeError, ValueError, OverflowError):
                            continue
                        if point_time <= 0 or point_value != point_value or abs(point_value) == float("inf"):
                            continue
                        value_map[point_time] = {"time": point_time, "value": point_value}

                    merged_indicators[indicator_key] = {
                        "name": name,
                        "buffer": buffer,
                        "values": value_map,
                    }

            ordered_bars = [merged_bars[t] for t in sorted(merged_bars)][-MAX_BARS:]
            keep_times = {bar["time"] for bar in ordered_bars}
            indicator_output = []
            for item in merged_indicators.values():
                ordered_values = [item["values"][t] for t in sorted(item["values"]) if t in keep_times]
                indicator_output.append({
                    "name": item["name"],
                    "buffer": item["buffer"],
                    "values": ordered_values[-MAX_BARS:],
                })

            mt4_store[key] = {
                "symbol": symbol,
                "timeframe": tf,
                "bars": ordered_bars,
                "indicators": indicator_output,
                "bid": _safe_number(frame.get("bid")),
                "ask": _safe_number(frame.get("ask")),
                "last": _safe_number(frame.get("last")),
                "digits": int(frame.get("digits", 5) or 5),
                "point": _safe_number(frame.get("point")),
                "received_at": received_at,
                "source": "MT4 terminal",
            }
            accepted[tf] = len(clean_bars)

    if not accepted:
        raise HTTPException(status_code=400, detail="No valid MT4 candle frames were received.")

    return {
        "ok": True,
        "symbol": symbol,
        "accepted": accepted,
        "received_at": received_at,
        "need_full_history": need_full_history,
    }


@app.get("/api/mt4/market/{symbol}/{timeframe}")
def mt4_market(symbol: str, timeframe: str):
    key = symbol.strip().upper() + "|" + timeframe.strip().upper()
    with lock:
        item = mt4_store.get(key)
        if item is None:
            raise HTTPException(status_code=404, detail="Waiting for the MT4 terminal to publish this symbol and timeframe.")
        result = dict(item)
        result["bars"] = list(item["bars"])
        result["indicators"] = [
            {
                "name": indicator["name"],
                "buffer": indicator["buffer"],
                "values": list(indicator["values"]),
            }
            for indicator in item.get("indicators", [])
        ]

    age = max(0, int(time.time()) - int(result["received_at"]))
    result["age_seconds"] = age
    result["stale"] = age > 15
    return result
