from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import kokincrypto_research as kr


def closes_from_returns(returns: list[float]) -> list[dict[str, float]]:
    price = 100.0
    rows = [{"timeS": 1_700_000_000, "close": price}]
    for i, ret in enumerate(returns, start=1):
        price *= 1.0 + ret
        rows.append({"timeS": 1_700_000_000 + i * 86_400, "close": price})
    return rows


def ohlc_from_closes(rows: list[dict[str, float]]) -> list[dict[str, float | None]]:
    out = []
    for i, row in enumerate(rows):
        close = float(row["close"])
        open_ = float(rows[i - 1]["close"]) if i > 0 else close
        out.append({
            "timeS": row["timeS"],
            "open": open_,
            "high": max(open_, close) * 1.01,
            "low": min(open_, close) * 0.99,
            "close": close,
            "volume": None,
        })
    return out


def dataset_for_overfit() -> dict:
    calm = [0.001] * 40
    tuned_bad_vol = [-0.12, 0.04] * 45
    untouched_good_vol = [0.12, -0.02] * 55
    returns = calm + tuned_bad_vol + untouched_good_vol
    equity = []
    value = 10_000.0
    for i, ret in enumerate(returns):
        value *= 1.0 + ret
        equity.append({"t": i, "value": value})
    passive = [{"t": p["t"], "value": p["value"] * 0.99} for p in equity]
    close_rows = closes_from_returns(returns)
    return {
        "schemaVersion": 1,
        "exportedAt": 1_700_000_000_000,
        "source": {"buildChannel": "lab", "dbPath": "fixture.db", "dataSource": "local_lab_db", "secretsIncluded": False},
        "assets": [{"assetId": "BTC", "points": len(returns) + 1, "firstTimeS": 1_700_000_000, "lastTimeS": 1_700_000_000 + len(returns) * 86_400}],
        "dailyCloses": {"BTC": close_rows},
        "timeframes": {"available": ["1d"], "preferred": ["15m", "1h", "4h", "1d"], "strategyTimeframe": "1d", "tags": []},
        "ohlcByTimeframe": {"1d": {"BTC": ohlc_from_closes(close_rows)}},
        "baseMix": [{"assetId": "BTC", "weight": 1.0}],
        "costProfile": {"preset": "conservative", "makerFeeBps": 40, "takerFeeBps": 60, "spreadBps": 10, "slippageBps": 15, "minUsefulTradeUsd": 25, "profitBufferMultiple": 2, "preferredLiquidity": "taker"},
        "simulationSettings": {"warmup": 200, "rebalanceEveryDays": 7, "accountSizesUsd": [100, 250, 500, 1000]},
        "strategyMetrics": {
            "days": len(returns),
            "assets": ["BTC"],
            "rebalanceEveryDays": 7,
            "tracks": {
                "hold": {"equity": equity},
                "passive": {"equity": passive},
                "signal": {"equity": equity},
                "momentum": {"equity": equity},
                "voltarget": {"equity": equity},
                "trendvol": {"equity": equity},
            },
        },
        "researchInbox": None,
        "workerState": {"proposals": [], "runs": []},
    }


class KokincryptoResearchTests(unittest.TestCase):
    def test_cli_accepts_dataset_and_writes_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            input_path = Path(tmp) / "input.json"
            output_path = Path(tmp) / "result.json"
            input_path.write_text(json.dumps(dataset_for_overfit()), encoding="utf-8")
            result = kr.analyze(input_path, output_path, None)
            written = json.loads(output_path.read_text(encoding="utf-8"))

        self.assertTrue(result["evidenceOnly"])
        self.assertTrue(written["evidenceOnly"])
        self.assertIn("volFilter", written["analyses"])
        self.assertIn("noiseAudit", written["analyses"])
        self.assertIn("volatilityForecast", written["analyses"])
        self.assertEqual(written["analyses"]["volatilityForecast"]["status"], "ok")

    def test_vol_filter_rejects_tuned_period_only_improvement(self) -> None:
        result = kr.vol_filter_validation(dataset_for_overfit())

        self.assertEqual(result["status"], "rejected_overfit")
        self.assertGreater(result["tunedPeriod"]["edgePct"], 0)
        self.assertLess(result["untouchedPeriod"]["edgePct"], 0)

    def test_cost_sensitivity_worsens_as_costs_increase(self) -> None:
        rows = kr.cost_sensitivity(dataset_for_overfit())
        returns = [row["filteredReturnPct"] for row in rows]

        self.assertEqual(len(rows), 4)
        self.assertTrue(all(a >= b for a, b in zip(returns, returns[1:])))

    def test_report_generation_is_headless(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            input_path = Path(tmp) / "input.json"
            output_path = Path(tmp) / "result.json"
            report_dir = Path(tmp) / "report"
            input_path.write_text(json.dumps(dataset_for_overfit()), encoding="utf-8")
            result = kr.analyze(input_path, output_path, report_dir)

            self.assertTrue(Path(result["report"]["htmlPath"]).exists())
            self.assertGreaterEqual(len(result["report"]["figures"]), 1)

    def test_dsp_filters_reduce_synthetic_noise(self) -> None:
        index = kr.pd.date_range("2026-01-01", periods=160, freq="D")
        smooth = kr.pd.Series(kr.np.sin(kr.np.linspace(0, 8, 160)), index=index)
        noisy = smooth + kr.pd.Series([0.08 if i % 2 == 0 else -0.08 for i in range(160)], index=index)
        filtered = kr.apply_dsp_filters(noisy, mode="causal")

        self.assertLess(filtered["ema"].diff().std(), filtered["raw"].diff().std())
        self.assertLess(filtered["butterworth"].diff().std(), filtered["raw"].diff().std())

    def test_low_timeframe_rejected_without_market_making_tag(self) -> None:
        dataset = dataset_for_overfit()
        dataset["timeframes"] = {"available": ["1m"], "preferred": ["15m", "1h", "4h", "1d"], "strategyTimeframe": "1m", "tags": []}
        audit = kr.timeframe_audit(dataset)

        self.assertEqual(audit["verdict"], "reject_noise")

    def test_heikin_ashi_and_renko_are_deterministic(self) -> None:
        frame = kr.ohlc_frame(dataset_for_overfit(), "1d")
        ha1 = kr.heikin_ashi(frame)
        ha2 = kr.heikin_ashi(frame)
        bricks = kr.renko_bricks(frame)

        self.assertTrue(ha1.equals(ha2))
        self.assertIn("close", ha1.columns)
        self.assertIn("direction", bricks.columns)

    def test_noise_audit_rejects_overfit_fixture(self) -> None:
        dataset = dataset_for_overfit()
        audit = kr.audit_strategy_noise(dataset)

        self.assertIn(audit["overallVerdict"], kr.AUDIT_VERDICTS)
        self.assertEqual(audit["pillars"]["overfitRisk"]["verdict"], "reject_overfit")

    def test_har_volatility_forecast_reports_missed_shocks(self) -> None:
        forecast = kr.har_volatility_forecast(dataset_for_overfit())

        self.assertEqual(forecast["status"], "ok")
        self.assertGreater(forecast["realizedVolatilityPct"], 0)
        self.assertGreaterEqual(forecast["missedVolShockCount"], 0)


if __name__ == "__main__":
    unittest.main()
