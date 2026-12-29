"""Offline water portal contract tests. Run with python3 tests/water_api.py."""

import json
from pathlib import Path
import runpy
import unittest

api = runpy.run_path(str(Path(__file__).resolve().parents[1] / "ha/custom_components/qiguang_water/api.py"))


class Response:
    status = 200

    def __init__(self, data):
        self.data = data

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def json(self, **kwargs):
        return self.data


class WaterTest(unittest.IsolatedAsyncioTestCase):
    def request(self, method, url, **kwargs):
        self.calls.append((method, url.split("/")[-1], kwargs))
        return Response(next(self.responses))

    async def test_read(self):
        self.calls = []
        self.responses = iter([
            {"list": [{"hostUserNo": "owner"}]},
            {"status": 0, "data": [{"list": [
                {"clientNo": "A", "ymoney": "311", "qmoney": "0", "address": "private"},
                {"clientNo": "B", "ymoney": 40},
            ]}, {}]},
            {"status": 0, "data": [
                {"clientNo": "B", "billDate": "2026-12-06", "waterUsed": 70},
                {"clientNo": "A", "billDate": "2026-11-06", "waterUsed": "15",
                 "currTo": "85", "waterFee": "51.00", "prevCopyDate": "2026-08-04",
                 "currCopyDate": "2026-11-05"},
            ]},
            {"status": 0, "data": []},
        ])
        result = await api["WaterClient"](self, "test").read("A")
        self.assertEqual([result[k] for k in ("balance", "arrears", "reading", "usage", "amount")],
                         [311, 0, 85, 15, 51])
        self.assertEqual(result["read_at"], "2026-11-05")
        self.assertEqual(len(result["history"]), 1)
        self.assertNotIn("private", str(result))
        self.assertEqual(json.loads(self.calls[1][2]["data"]["requestPara"])["hostuserno"], "owner")
        self.assertEqual(json.loads(self.calls[2][2]["params"]["requestPara"])["clientNo"], "A")

    async def test_expiry(self):
        self.calls = []
        self.responses = iter([{"status": 11}])
        with self.assertRaises(api["AuthExpired"]):
            await api["WaterClient"](self, "test").read("A")

    def test_missing(self):
        result = api["summarize"]({"clientNo": "A", "qmoney": "", "ymoney": None}, [])
        for field in ("arrears", "balance", "reading", "usage", "amount"):
            self.assertIsNone(result[field])


if __name__ == "__main__":
    unittest.main()
