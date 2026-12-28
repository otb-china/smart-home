"""Offline replay of daily IMPC readings."""
from datetime import date, timezone
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "daily", Path(__file__).parents[1] / "custom_components/qiguang_energy/daily.py")
daily = importlib.util.module_from_spec(spec)
spec.loader.exec_module(daily)


class EnergyTest(unittest.TestCase):
    def test_only_settled_days(self):
        self.assertEqual(daily.readings({
            "2026-12-29": 5, "2026-12-28": 1, "2026-12-27": "0",
            "2026-12-26": -1, "2026-12-25": "NaN", "2026-12-24": None,
            "2026-02-30": 42, "account_number": "123",
        }, date(2026, 12, 28)), {"2026-12-27": "0"})

    def test_gap_correction_and_replay(self):
        days = {"2026-01-01": "0.2", "2025-12-30": "0.1"}
        points = list(daily.series(days))
        self.assertEqual([v for _, v in points], [0, 0.1, 0.3])
        self.assertEqual(points[0][0].isoformat(), "2025-12-29T23:00:00+08:00")
        self.assertEqual(points[-1][0].astimezone(timezone.utc).hour, 15)
        for _ in range(2):
            days.update({"2025-12-30": "1", "2025-12-31": "2"})
            self.assertEqual([v for _, v in daily.series(days)], [0, 1, 3, 3.2])


spec = importlib.util.spec_from_file_location(
    "insights", Path(__file__).parents[1] / "custom_components/qiguang_energy/insights.py")
insights = importlib.util.module_from_spec(spec)
spec.loader.exec_module(insights)


class MonitorTest(unittest.TestCase):
    def test_replay_no_duplicate(self):
        record = {"enabled": True}
        days = {f"2026-12-{n:02}": "2" for n in range(1, 15)}
        today = date(2026, 12, 16)
        self.assertFalse(insights.evaluate(record, days, 80, today))
        days["2026-12-15"] = "5"
        self.assertEqual(len(insights.evaluate(record, days, 10, today)), 2)
        self.assertFalse(insights.evaluate(record, days, 10, today))
        self.assertEqual(len(record["alerts"]), 2)
        del days["2026-12-04"]
        self.assertIsNone(insights.anomaly(days, "2026-12-15", 50))
        self.assertFalse(insights.evaluate({}, days, 2, today))

    def test_wash_rollover(self):
        from datetime import datetime
        now = datetime(2026, 12, 28)
        old = insights.wash({}, [10, 100, 5], now)
        self.assertEqual(insights.wash(old, [10, 125, 5.2], now), old)
        new = insights.wash(old, [11, 130, 5.2], now)
        self.assertEqual(new["rows"][0]["water"], 30)
        self.assertEqual(new["rows"][0]["power"], 0.2)
        self.assertEqual(insights.wash(new, [12, "unknown", 5.5], now), new)
        self.assertEqual(insights.wash(new, [13, 180, 6], now)["rows"][0]["count"], 2)
        self.assertEqual(insights.wash(new, [0, 0, 0], now)["rows"], new["rows"])
