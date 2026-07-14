#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns
from scipy import signal
from scipy import stats


TIMEFRAME_MINUTES = {"1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "6h": 360, "1d": 1440}
LOW_NOISE_TIMEFRAMES = {"15m", "1h", "4h", "1d"}
AUDIT_VERDICTS = {"pass", "warn", "reject_noise", "reject_overfit", "insufficient_data"}


def pct(value: float) -> float:
    return float(value * 100.0)


def max_drawdown_pct(equity: pd.Series) -> float:
    if equity.empty:
        return 0.0
    peak = equity.cummax()
    dd = equity / peak - 1.0
    return pct(float(dd.min()))


def return_pct(returns: pd.Series) -> float:
    if returns.empty:
        return 0.0
    return pct(float((1.0 + returns).prod() - 1.0))


def portfolio_returns(dataset: dict[str, Any], single_asset: str | None = None) -> pd.Series:
    closes = dataset.get("dailyCloses", {})
    base_mix = dataset.get("baseMix", [])
    if single_asset is not None:
        base_mix = [{"assetId": single_asset, "weight": 1.0}]

    columns: dict[str, pd.Series] = {}
    weights: dict[str, float] = {}
    for row in base_mix:
        asset_id = str(row.get("assetId", "")).upper()
        rows = closes.get(asset_id, [])
        if not rows:
            continue
        series = pd.Series(
            data=[float(r["close"]) for r in rows if float(r.get("close", 0)) > 0],
            index=pd.to_datetime([int(r["timeS"]) for r in rows if float(r.get("close", 0)) > 0], unit="s", utc=True),
            name=asset_id,
        ).sort_index()
        if len(series) >= 3:
            columns[asset_id] = series
            weights[asset_id] = float(row.get("weight", 0))

    if not columns:
        return pd.Series(dtype=float)

    frame = pd.DataFrame(columns).dropna()
    if frame.empty:
        return pd.Series(dtype=float)

    w_sum = sum(weights.get(c, 0.0) for c in frame.columns)
    if w_sum <= 0:
        equal = 1.0 / len(frame.columns)
        weights = {c: equal for c in frame.columns}
    else:
        weights = {c: weights.get(c, 0.0) / w_sum for c in frame.columns}
    returns = frame.pct_change().dropna()
    weighted = sum(returns[c] * weights[c] for c in frame.columns)
    return weighted.dropna()


def ohlc_frame(dataset: dict[str, Any], timeframe: str = "1d", single_asset: str | None = None) -> pd.DataFrame:
    by_tf = dataset.get("ohlcByTimeframe", {})
    by_asset = by_tf.get(timeframe, {}) if isinstance(by_tf, dict) else {}
    base_mix = dataset.get("baseMix", [])
    asset_id = single_asset or (str(base_mix[0].get("assetId", "")).upper() if base_mix else "")
    rows = by_asset.get(asset_id, []) if isinstance(by_asset, dict) else []
    if not rows and single_asset is None and isinstance(by_asset, dict) and by_asset:
        rows = next(iter(by_asset.values()))
    if not rows:
        closes = dataset.get("dailyCloses", {}).get(asset_id, []) if asset_id else []
        rows = [
            {
                "timeS": r["timeS"],
                "open": r["close"],
                "high": r["close"],
                "low": r["close"],
                "close": r["close"],
                "volume": None,
            }
            for r in closes
        ]
    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    frame = pd.DataFrame(rows)
    frame.index = pd.to_datetime(frame["timeS"].astype(int), unit="s", utc=True)
    cols = ["open", "high", "low", "close", "volume"]
    for col in cols:
        if col not in frame:
            frame[col] = np.nan
    return frame[cols].sort_index().astype({"open": float, "high": float, "low": float, "close": float})


def butterworth_lowpass(series: pd.Series, cutoff: float = 0.08, order: int = 3, mode: str = "offline") -> pd.Series:
    clean = series.astype(float).replace([np.inf, -np.inf], np.nan).ffill().bfill()
    if len(clean) < max(12, order * 4):
        return clean.copy()
    sos = signal.butter(order, cutoff, btype="lowpass", output="sos")
    if mode == "causal":
        values = signal.sosfilt(sos, clean.to_numpy())
    else:
        values = signal.sosfiltfilt(sos, clean.to_numpy())
    return pd.Series(values, index=series.index, name="butterworth")


def causal_savgol(series: pd.Series, window: int = 11, polyorder: int = 2) -> pd.Series:
    clean = series.astype(float).replace([np.inf, -np.inf], np.nan).ffill().bfill()
    window = max(polyorder + 2, window if window % 2 == 1 else window + 1)
    out: list[float] = []
    x = np.arange(window)
    for i in range(len(clean)):
        if i + 1 < window:
            out.append(float(clean.iloc[i]))
            continue
        y = clean.iloc[i + 1 - window:i + 1].to_numpy()
        coeffs = np.polyfit(x, y, polyorder)
        out.append(float(np.polyval(coeffs, window - 1)))
    return pd.Series(out, index=series.index, name="savgol")


def apply_dsp_filters(series: pd.Series, mode: str = "offline") -> pd.DataFrame:
    clean = series.astype(float).replace([np.inf, -np.inf], np.nan).ffill().bfill()
    frame = pd.DataFrame({"raw": clean})
    frame["ema"] = clean.ewm(span=10, adjust=False).mean()
    frame["butterworth"] = butterworth_lowpass(clean, mode=mode)
    if len(clean) >= 11:
        if mode == "causal":
            frame["savgol"] = causal_savgol(clean)
        else:
            frame["savgol"] = signal.savgol_filter(clean.to_numpy(), 11, 2, mode="interp")
    else:
        frame["savgol"] = clean
    return frame


def heikin_ashi(ohlc: pd.DataFrame) -> pd.DataFrame:
    if ohlc.empty:
        return pd.DataFrame(columns=["open", "high", "low", "close"])
    ha_close = (ohlc["open"] + ohlc["high"] + ohlc["low"] + ohlc["close"]) / 4.0
    ha_open = []
    for i, close in enumerate(ha_close):
        if i == 0:
            ha_open.append(float((ohlc["open"].iloc[0] + ohlc["close"].iloc[0]) / 2.0))
        else:
            ha_open.append(float((ha_open[-1] + ha_close.iloc[i - 1]) / 2.0))
    frame = pd.DataFrame(index=ohlc.index)
    frame["open"] = ha_open
    frame["close"] = ha_close
    frame["high"] = pd.concat([ohlc["high"], frame["open"], frame["close"]], axis=1).max(axis=1)
    frame["low"] = pd.concat([ohlc["low"], frame["open"], frame["close"]], axis=1).min(axis=1)
    return frame[["open", "high", "low", "close"]]


def true_range(ohlc: pd.DataFrame) -> pd.Series:
    prev_close = ohlc["close"].shift(1)
    return pd.concat([
        ohlc["high"] - ohlc["low"],
        (ohlc["high"] - prev_close).abs(),
        (ohlc["low"] - prev_close).abs(),
    ], axis=1).max(axis=1)


def renko_bricks(ohlc: pd.DataFrame, atr_multiple: float = 1.0) -> pd.DataFrame:
    if ohlc.empty or len(ohlc) < 20:
        return pd.DataFrame(columns=["time", "close", "direction"])
    atr = true_range(ohlc).rolling(14).mean().dropna()
    brick_size = float(atr.iloc[-1] * atr_multiple) if not atr.empty else 0.0
    if not np.isfinite(brick_size) or brick_size <= 0:
        return pd.DataFrame(columns=["time", "close", "direction"])
    bricks: list[dict[str, Any]] = []
    last = float(ohlc["close"].iloc[0])
    for ts, close in ohlc["close"].items():
        price = float(close)
        while price >= last + brick_size:
            last += brick_size
            bricks.append({"time": ts.isoformat(), "close": last, "direction": 1})
        while price <= last - brick_size:
            last -= brick_size
            bricks.append({"time": ts.isoformat(), "close": last, "direction": -1})
    return pd.DataFrame(bricks)


def window_metrics(returns: pd.Series, cost_bps: float, multiplier: float = 1.0) -> dict[str, float]:
    if len(returns) < 30:
        return {
            "rawReturnPct": 0.0,
            "filteredReturnPct": 0.0,
            "edgePct": 0.0,
            "rawMaxDrawdownPct": 0.0,
            "filteredMaxDrawdownPct": 0.0,
            "falseSignalReductionPct": 0.0,
        }

    rolling_vol = returns.rolling(20).std().shift(1) * math.sqrt(365.0) * 100.0
    exposure = pd.Series(np.where(rolling_vol > 80.0, 0.35, 1.0), index=returns.index).fillna(1.0)
    turnover = exposure.diff().abs().fillna(0.0)
    cost = turnover * (cost_bps * multiplier / 10_000.0)
    filtered = returns * exposure - cost

    raw_equity = (1.0 + returns).cumprod()
    filtered_equity = (1.0 + filtered).cumprod()
    raw_neg = int((returns < 0).sum())
    filtered_neg = int((filtered < 0).sum())
    false_signal_reduction = ((raw_neg - filtered_neg) / raw_neg * 100.0) if raw_neg > 0 else 0.0
    raw_return = return_pct(returns)
    filtered_return = return_pct(filtered)
    return {
        "rawReturnPct": raw_return,
        "filteredReturnPct": filtered_return,
        "edgePct": filtered_return - raw_return,
        "rawMaxDrawdownPct": max_drawdown_pct(raw_equity),
        "filteredMaxDrawdownPct": max_drawdown_pct(filtered_equity),
        "falseSignalReductionPct": float(false_signal_reduction),
    }


def verdict(metric: dict[str, float], min_edge: float) -> bool:
    return metric["edgePct"] >= min_edge and metric["filteredMaxDrawdownPct"] >= metric["rawMaxDrawdownPct"] - 1.0


def vol_filter_validation(dataset: dict[str, Any]) -> dict[str, Any]:
    returns = portfolio_returns(dataset)
    cost = dataset.get("costProfile", {})
    cost_bps = float(cost.get("takerFeeBps", 60)) + float(cost.get("spreadBps", 10)) + float(cost.get("slippageBps", 15))
    if len(returns) < 160:
        empty = window_metrics(returns, cost_bps)
        return {
            "status": "insufficient_data",
            "tunedPeriod": empty,
            "untouchedPeriod": empty,
            "crossAsset": empty,
            "costShock": empty,
            "recommendation": "Not enough aligned history for Python volatility-filter validation.",
        }

    split = len(returns) // 2
    tuned = window_metrics(returns.iloc[:split], cost_bps)
    untouched = window_metrics(returns.iloc[split:], cost_bps)
    cost_shock = window_metrics(returns, cost_bps, 3.0)
    cross_metrics = []
    for row in dataset.get("baseMix", []):
        asset_id = str(row.get("assetId", "")).upper()
        asset_returns = portfolio_returns(dataset, asset_id)
        if len(asset_returns) >= 160:
            cross_metrics.append(window_metrics(asset_returns, cost_bps))
    cross = {
        key: float(np.mean([m[key] for m in cross_metrics])) if cross_metrics else 0.0
        for key in tuned.keys()
    }

    tuned_ok = verdict(tuned, 0.25)
    untouched_ok = verdict(untouched, 0.1)
    cross_ok = verdict(cross, 0.05)
    cost_ok = verdict(cost_shock, 0.0)
    if tuned_ok and untouched_ok and cross_ok and cost_ok:
        status = "passed"
        recommendation = "Volatility filter generalized across untouched, cross-asset, and cost-shock checks. Keep it as Lab evidence until forward paper confirms."
    elif tuned_ok and (not untouched_ok or not cross_ok):
        status = "rejected_overfit"
        recommendation = "Volatility filter improved the tuned period but failed untouched or cross-asset checks; treat it as likely overfit."
    else:
        status = "warning"
        recommendation = "Volatility filter did not show enough robust net-after-cost edge to affect behavior."

    return {
        "status": status,
        "tunedPeriod": tuned,
        "untouchedPeriod": untouched,
        "crossAsset": cross,
        "costShock": cost_shock,
        "recommendation": recommendation,
    }


def cost_sensitivity(dataset: dict[str, Any]) -> list[dict[str, float]]:
    returns = portfolio_returns(dataset)
    cost = dataset.get("costProfile", {})
    base_bps = float(cost.get("takerFeeBps", 60)) + float(cost.get("spreadBps", 10)) + float(cost.get("slippageBps", 15))
    rows = []
    for multiplier in [1.0, 2.0, 3.0, 5.0]:
      metric = window_metrics(returns, base_bps, multiplier)
      rows.append({
          "costMultiplier": multiplier,
          "costBps": base_bps * multiplier,
          "filteredReturnPct": metric["filteredReturnPct"],
          "edgePct": metric["edgePct"],
      })
    return rows


def equity_returns(track: dict[str, Any]) -> pd.Series:
    equity = pd.Series([float(p["value"]) for p in track.get("equity", [])], dtype=float)
    if len(equity) < 3:
        return pd.Series(dtype=float)
    return equity.pct_change().dropna()


def statistical_edge(dataset: dict[str, Any]) -> dict[str, Any]:
    metrics = dataset.get("strategyMetrics")
    if not metrics:
        return {"status": "insufficient_data", "strategies": []}
    tracks = metrics.get("tracks", {})
    passive = equity_returns(tracks.get("passive", {}))
    out = []
    for name in ["signal", "momentum", "voltarget", "trendvol"]:
        active = equity_returns(tracks.get(name, {}))
        n = min(len(active), len(passive))
        if n < 30:
            out.append({"strategy": name, "status": "insufficient_data", "sampleDays": int(n), "meanDailyExcessPct": 0.0, "pValue": None})
            continue
        diff = active.iloc[-n:].reset_index(drop=True) - passive.iloc[-n:].reset_index(drop=True)
        test = stats.ttest_1samp(diff.to_numpy(), 0.0, nan_policy="omit")
        mean_excess = pct(float(diff.mean()))
        p_value = float(test.pvalue) if np.isfinite(test.pvalue) else 1.0
        status = "positive" if mean_excess > 0 and p_value < 0.05 else "inconclusive" if mean_excess > 0 else "no_edge"
        out.append({"strategy": name, "status": status, "sampleDays": int(n), "meanDailyExcessPct": mean_excess, "pValue": p_value})
    return {"status": "complete", "strategies": out}


def regime_notes(dataset: dict[str, Any]) -> dict[str, Any]:
    returns = portfolio_returns(dataset)
    if len(returns) < 30:
        return {"status": "insufficient_data", "notes": ["Not enough returns to classify regime."]}
    annual_vol = returns.rolling(30).std().dropna() * math.sqrt(365.0) * 100.0
    latest_vol = float(annual_vol.iloc[-1]) if not annual_vol.empty else 0.0
    q80 = float(annual_vol.quantile(0.8)) if not annual_vol.empty else 0.0
    label = "high_vol" if latest_vol >= q80 else "normal_vol"
    note = f"Latest 30-day annualized vol is {latest_vol:.1f}%; 80th percentile is {q80:.1f}%."
    return {"status": label, "latestAnnualVolPct": latest_vol, "p80AnnualVolPct": q80, "notes": [note]}


def har_volatility_forecast(dataset: dict[str, Any]) -> dict[str, Any]:
    returns = portfolio_returns(dataset)
    if len(returns) < 45:
        latest = float(returns.tail(30).std() * math.sqrt(365.0) * 100.0) if len(returns) >= 3 else 0.0
        return {
            "status": "insufficient_data",
            "realizedVolatilityPct": latest,
            "forecastVolatilityPct": 0.0,
            "realizedToForecastRatio": 0.0,
            "rmsePct": 0.0,
            "rmspe": 0.0,
            "missedVolShockCount": 0,
            "note": "Not enough history for HAR-style volatility forecasting.",
        }

    forecasts: list[float] = []
    realized: list[float] = []
    missed = 0
    for i in range(30, len(returns)):
        daily = abs(float(returns.iloc[i - 1])) * math.sqrt(365.0) * 100.0
        weekly = float(returns.iloc[max(0, i - 7):i].std() * math.sqrt(365.0) * 100.0)
        monthly = float(returns.iloc[max(0, i - 30):i].std() * math.sqrt(365.0) * 100.0)
        forecast = 0.5 * daily + 0.3 * weekly + 0.2 * monthly
        actual = abs(float(returns.iloc[i])) * math.sqrt(365.0) * 100.0
        if np.isfinite(forecast) and np.isfinite(actual):
            forecasts.append(float(forecast))
            realized.append(float(actual))
            if forecast > 0 and actual / forecast >= 2.0:
                missed += 1
    f = np.array(forecasts, dtype=float)
    r = np.array(realized, dtype=float)
    rmse = float(np.sqrt(np.mean((r - f) ** 2))) if len(f) else 0.0
    rmspe = float(np.sqrt(np.mean(np.where(r > 0, ((r - f) / r) ** 2, 0.0)))) if len(f) else 0.0
    latest_forecast = float(f[-1]) if len(f) else 0.0
    latest_realized = float(returns.tail(30).std() * math.sqrt(365.0) * 100.0)
    return {
        "status": "ok",
        "realizedVolatilityPct": latest_realized,
        "forecastVolatilityPct": latest_forecast,
        "realizedToForecastRatio": latest_realized / latest_forecast if latest_forecast > 0 else 0.0,
        "rmsePct": rmse,
        "rmspe": rmspe,
        "missedVolShockCount": int(missed),
        "note": f"HAR-style forecast latest {latest_forecast:.1f}% vs realized {latest_realized:.1f}%; missed {missed} volatility shock day(s).",
    }


def timeframe_audit(dataset: dict[str, Any]) -> dict[str, Any]:
    info = dataset.get("timeframes", {})
    strategy_tf = str(info.get("strategyTimeframe", "1d"))
    tags = {str(tag).lower() for tag in info.get("tags", [])}
    available = [str(tf) for tf in info.get("available", ["1d"])]
    preferred = [str(tf) for tf in info.get("preferred", ["15m", "1h", "4h", "1d"])]
    if strategy_tf in {"1m", "5m"} and "market_making" not in tags:
        verdict = "reject_noise"
        note = f"{strategy_tf} evidence is too microstructure-noisy without a market-making model for spread, queue, latency, and fees."
    elif strategy_tf not in LOW_NOISE_TIMEFRAMES:
        verdict = "warn"
        note = f"{strategy_tf} is not a preferred structural timeframe; validate against {', '.join(preferred)}."
    elif not any(tf in available for tf in preferred):
        verdict = "warn"
        note = "No preferred timeframe evidence is exported yet; current audit is limited."
    else:
        verdict = "pass"
        note = f"{strategy_tf} evidence is compatible with the Lab noise standard."
    return {
        "verdict": verdict,
        "strategyTimeframe": strategy_tf,
        "available": available,
        "preferred": preferred,
        "tags": sorted(tags),
        "note": note,
    }


def dsp_audit(dataset: dict[str, Any]) -> dict[str, Any]:
    returns = portfolio_returns(dataset)
    if len(returns) < 60:
        return {"verdict": "insufficient_data", "noiseReductionPct": 0.0, "methods": {}, "note": "Not enough returns for DSP audit."}
    cumulative = (1.0 + returns).cumprod()
    offline = apply_dsp_filters(cumulative, mode="offline")
    causal = apply_dsp_filters(cumulative, mode="causal")
    raw_noise = float(offline["raw"].diff().std())
    methods: dict[str, dict[str, float]] = {}
    for col in ["ema", "butterworth", "savgol"]:
        offline_noise = float(offline[col].diff().std())
        causal_noise = float(causal[col].diff().std())
        reduction = (1.0 - offline_noise / raw_noise) * 100.0 if raw_noise > 0 else 0.0
        causal_reduction = (1.0 - causal_noise / raw_noise) * 100.0 if raw_noise > 0 else 0.0
        methods[col] = {
            "offlineNoiseReductionPct": reduction,
            "causalNoiseReductionPct": causal_reduction,
            "offlineLagProxyPct": pct(float((offline[col] / offline["raw"] - 1.0).abs().median())),
        }
    best = max((m["causalNoiseReductionPct"] for m in methods.values()), default=0.0)
    verdict = "pass" if best >= 10 else "warn"
    return {
        "verdict": verdict,
        "noiseReductionPct": best,
        "methods": methods,
        "note": "DSP smoothing reduced causal curve noise." if verdict == "pass" else "DSP smoothing did not materially reduce causal noise.",
    }


def structural_audit(dataset: dict[str, Any]) -> dict[str, Any]:
    frame = ohlc_frame(dataset, "1d")
    if frame.empty or len(frame) < 30:
        return {"verdict": "insufficient_data", "heikinAshiNoiseReductionPct": 0.0, "renkoBrickCount": 0, "note": "Not enough OHLC evidence for structural audit."}
    raw_returns = frame["close"].pct_change().dropna()
    ha = heikin_ashi(frame)
    ha_returns = ha["close"].pct_change().dropna()
    raw_noise = float(raw_returns.std())
    ha_noise = float(ha_returns.std())
    reduction = (1.0 - ha_noise / raw_noise) * 100.0 if raw_noise > 0 else 0.0
    bricks = renko_bricks(frame)
    verdict = "pass" if reduction >= 5 and len(bricks) > 0 else "warn"
    return {
        "verdict": verdict,
        "heikinAshiNoiseReductionPct": reduction,
        "renkoBrickCount": int(len(bricks)),
        "rawReturnVolPct": pct(raw_noise),
        "heikinAshiReturnVolPct": pct(ha_noise),
        "note": "Structural transforms reduced return noise." if verdict == "pass" else "Structural transforms are evidence-only; no robust improvement detected yet.",
    }


def overfit_audit(dataset: dict[str, Any], vol_filter: dict[str, Any]) -> dict[str, Any]:
    metrics = dataset.get("strategyMetrics") or {}
    walk = metrics.get("walkForward") or {}
    sig = metrics.get("significance") or {}
    dsr = sig.get("dsr")
    walk_verdict = walk.get("verdict", "insufficient_data")
    tuned = vol_filter.get("tunedPeriod", {}).get("edgePct", 0.0)
    untouched = vol_filter.get("untouchedPeriod", {}).get("edgePct", 0.0)
    degradation = float(tuned) - float(untouched)
    cost_edge = float(vol_filter.get("costShock", {}).get("edgePct", 0.0))
    if vol_filter.get("status") == "rejected_overfit" or walk_verdict == "lags_passive":
        verdict = "reject_overfit"
    elif walk_verdict == "insufficient_data":
        verdict = "insufficient_data"
    elif dsr is not None and float(dsr) < 0.6:
        verdict = "warn"
    elif degradation > 20 or cost_edge < 0:
        verdict = "warn"
    else:
        verdict = "pass"
    return {
        "verdict": verdict,
        "walkForwardVerdict": walk_verdict,
        "dsr": dsr,
        "tunedVsUntouchedEdgeDecayPct": degradation,
        "costShockEdgePct": cost_edge,
        "note": "Overfit controls rejected the evidence." if verdict == "reject_overfit" else "Overfit controls did not reject the evidence, but forward paper still decides readiness.",
    }


def risk_audit(dataset: dict[str, Any]) -> dict[str, Any]:
    metrics = dataset.get("strategyMetrics")
    if not metrics:
        return {"verdict": "insufficient_data", "maxDrawdownPct": 0.0, "annualCostDragPct": 0.0, "note": "No strategy metrics exported."}
    tracks = metrics.get("tracks", {})
    candidate = tracks.get("trendvol") or tracks.get("passive") or {}
    m = candidate.get("metrics", {})
    max_dd = float(m.get("maxDrawdownPct", 0.0))
    cost_usd = float(candidate.get("costUsd", 0.0))
    days = max(1.0, float(metrics.get("days", 1)))
    annual_cost_drag = cost_usd / 10_000.0 * 100.0 * (365.0 / days)
    if max_dd <= -25:
        verdict = "reject_noise"
        note = "Drawdown exceeds the Lab hard-risk audit threshold."
    elif max_dd <= -12 or annual_cost_drag > 5:
        verdict = "warn"
        note = "Risk audit flags drawdown or annual cost drag."
    else:
        verdict = "pass"
        note = "Risk audit did not flag hard drawdown or cost-drag pressure."
    return {"verdict": verdict, "maxDrawdownPct": max_dd, "annualCostDragPct": annual_cost_drag, "note": note}


def combine_verdict(verdicts: list[str]) -> str:
    if any(v == "reject_overfit" for v in verdicts):
        return "reject_overfit"
    if any(v == "reject_noise" for v in verdicts):
        return "reject_noise"
    if all(v == "insufficient_data" for v in verdicts):
        return "insufficient_data"
    if any(v in {"warn", "insufficient_data"} for v in verdicts):
        return "warn"
    return "pass"


def audit_strategy_noise(dataset: dict[str, Any], vol_filter: dict[str, Any] | None = None) -> dict[str, Any]:
    vol = vol_filter or vol_filter_validation(dataset)
    regime = regime_notes(dataset)
    regime_verdict = "insufficient_data" if regime["status"] == "insufficient_data" else "warn" if regime["status"] == "high_vol" else "pass"
    regime_report = {"verdict": regime_verdict, **regime}
    timeframe = timeframe_audit(dataset)
    dsp = dsp_audit(dataset)
    structure = structural_audit(dataset)
    overfit = overfit_audit(dataset, vol)
    risk = risk_audit(dataset)
    pillars = {
        "regime": regime_report,
        "timeframe": timeframe,
        "dsp": dsp,
        "structure": structure,
        "overfitRisk": overfit,
        "risk": risk,
    }
    overall = combine_verdict([str(p.get("verdict", "warn")) for p in pillars.values()])
    recommendations = [
        "Use this noise audit as Lab evidence only; do not advance real-readiness without forward paper.",
        timeframe["note"],
        overfit["note"],
        risk["note"],
    ]
    return {
        "schema": "NoiseAuditReport/v1",
        "overallVerdict": overall,
        "pillars": pillars,
        "recommendations": recommendations,
    }


def drawdown_series(values: pd.Series) -> pd.Series:
    if values.empty:
        return values
    return values / values.cummax() - 1.0


def generate_report(dataset: dict[str, Any], result: dict[str, Any], report_dir: Path) -> dict[str, Any]:
    report_dir.mkdir(parents=True, exist_ok=True)
    figures: list[str] = []
    sns.set_theme(style="whitegrid")

    metrics = dataset.get("strategyMetrics")
    if metrics:
        tracks = metrics.get("tracks", {})
        fig, ax = plt.subplots(figsize=(9, 5))
        for name in ["hold", "passive", "momentum", "voltarget", "trendvol"]:
            equity = pd.Series([float(p["value"]) for p in tracks.get(name, {}).get("equity", [])], dtype=float)
            if not equity.empty:
                ax.plot(equity.index, equity.values, label=name)
        ax.set_title("Strategy equity curves")
        ax.set_ylabel("Value")
        ax.legend()
        path = report_dir / "equity-curves.png"
        fig.tight_layout()
        fig.savefig(path)
        plt.close(fig)
        figures.append(str(path))

        fig, ax = plt.subplots(figsize=(9, 5))
        for name in ["hold", "passive", "trendvol"]:
            equity = pd.Series([float(p["value"]) for p in tracks.get(name, {}).get("equity", [])], dtype=float)
            if not equity.empty:
                ax.plot(drawdown_series(equity).index, drawdown_series(equity).values * 100.0, label=name)
        ax.set_title("Drawdown")
        ax.set_ylabel("Drawdown %")
        ax.legend()
        path = report_dir / "drawdown.png"
        fig.tight_layout()
        fig.savefig(path)
        plt.close(fig)
        figures.append(str(path))

    sensitivity = pd.DataFrame(result["analyses"]["costSensitivity"])
    if not sensitivity.empty:
        fig, ax = plt.subplots(figsize=(8, 4))
        sns.lineplot(data=sensitivity, x="costMultiplier", y="filteredReturnPct", marker="o", ax=ax)
        ax.set_title("Vol filter cost sensitivity")
        ax.set_ylabel("Filtered return %")
        path = report_dir / "cost-sensitivity.png"
        fig.tight_layout()
        fig.savefig(path)
        plt.close(fig)
        figures.append(str(path))

    noise = result["analyses"].get("noiseAudit", {})
    dsp_methods = noise.get("pillars", {}).get("dsp", {}).get("methods", {}) if isinstance(noise, dict) else {}
    if dsp_methods:
        returns = portfolio_returns(dataset)
        cumulative = (1.0 + returns).cumprod()
        smooth = apply_dsp_filters(cumulative, mode="offline")
        fig, ax = plt.subplots(figsize=(9, 5))
        for col in ["raw", "ema", "butterworth", "savgol"]:
            ax.plot(smooth.index, smooth[col], label=col)
        ax.set_title("Raw vs DSP-smoothed cumulative curve")
        ax.legend()
        path = report_dir / "dsp-smoothing.png"
        fig.tight_layout()
        fig.savefig(path)
        plt.close(fig)
        figures.append(str(path))

    regime = noise.get("pillars", {}).get("regime", {}) if isinstance(noise, dict) else {}
    if regime:
        fig, ax = plt.subplots(figsize=(7, 4))
        values = [float(regime.get("latestAnnualVolPct", 0.0)), float(regime.get("p80AnnualVolPct", 0.0))]
        sns.barplot(x=["latest 30d vol", "80th pct vol"], y=values, ax=ax)
        ax.set_title("Regime volatility check")
        ax.set_ylabel("Annualized volatility %")
        path = report_dir / "regime-volatility.png"
        fig.tight_layout()
        fig.savefig(path)
        plt.close(fig)
        figures.append(str(path))

    html_path = report_dir / "index.html"
    html = [
        "<!doctype html><meta charset='utf-8'><title>kokincrypto Lab Python Research</title>",
        "<h1>kokincrypto Lab Python Research</h1>",
        "<p>Evidence-only report. This does not affect live trading, readiness, controller guardrails, or worker proposals.</p>",
        f"<pre>{json.dumps(result['analyses'], indent=2)}</pre>",
        *[f"<h2>{Path(path).stem}</h2><img src='{Path(path).name}' style='max-width:100%;height:auto'>" for path in figures],
    ]
    html_path.write_text("\n".join(html), encoding="utf-8")
    return {"htmlPath": str(html_path), "figures": figures}


def analyze(input_path: Path, output_path: Path, report_dir: Path | None) -> dict[str, Any]:
    dataset = json.loads(input_path.read_text(encoding="utf-8"))
    vol_filter = vol_filter_validation(dataset)
    analyses = {
        "volFilter": vol_filter,
        "costSensitivity": cost_sensitivity(dataset),
        "statisticalEdge": statistical_edge(dataset),
        "regime": regime_notes(dataset),
        "volatilityForecast": har_volatility_forecast(dataset),
    }
    analyses["noiseAudit"] = audit_strategy_noise(dataset, vol_filter)
    recommendations = [
        analyses["volFilter"]["recommendation"],
        *analyses["noiseAudit"]["recommendations"],
        "Python research output is evidence-only; forward paper outcomes remain the source of real-readiness.",
    ]
    result: dict[str, Any] = {
        "schemaVersion": 1,
        "generatedAt": int(pd.Timestamp.now(tz="UTC").timestamp() * 1000),
        "evidenceOnly": True,
        "mutates": {
            "liveExecution": False,
            "realReadiness": False,
            "controllerGuardrails": False,
            "workerProposals": False,
        },
        "analyses": analyses,
        "recommendations": recommendations,
        "report": {"htmlPath": None, "figures": []},
    }
    if report_dir is not None:
        result["report"] = generate_report(dataset, result, report_dir)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="kokincrypto Lab offline Python research runner")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--report-dir", type=Path)
    args = parser.parse_args()
    result = analyze(args.input, args.output, args.report_dir)
    print(f"Wrote Python research result: {args.output}")
    if result["report"]["htmlPath"]:
        print(f"Wrote Python research report: {result['report']['htmlPath']}")


if __name__ == "__main__":
    main()
