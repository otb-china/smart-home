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
