"""模拟蒙电云端响应，不访问网络。"""

from datetime import datetime
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

spec = importlib.util.spec_from_file_location(
    "mdej", Path(__file__).parents[1] / "custom_components/impc_energy/mdej_api.py")
mdej = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mdej)


class MeterTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.session = MagicMock()
        self.api = mdej.MeterAPI(self.session, "test", "001")
        self.response = self.session.request.return_value.__aenter__.return_value
        self.response.status = 200
        self.response.json = AsyncMock()

    def respond(self, data):
        self.response.json.return_value = {"code": 0, "data": data}

    async def test_accounts_and_auth(self):
        self.respond([{"yhdabh": "001", "yhmc": "住宅"}, {"yhdabh": "002", "yhmc": "车位"}])
        self.assertEqual(await self.api.users(), {"001": "住宅", "002": "车位"})
        self.response.json.return_value = {"code": 2, "data": "private"}
        with self.assertRaises(mdej.AuthExpired) as ctx:
            await self.api.users()
        self.assertNotIn("private", str(ctx.exception))

    async def test_daily_independent_of_balance(self):
        with self.assertRaises(ValueError):
            await self.api.balance(None)
        self.respond([{"rq": "2026/02/09", "dl": "1.2"}, {"rq": "2026/02/08", "dl": "0"},
                      {"rq": "2026/02/10", "dl": "NaN"}, {"rq": "2026/02/11"},
                      {"rq": "2026/02/30", "dl": 5}])
        self.assertEqual(await self.api.daily_consumption(), (1.2, {"2026-02-09": 1.2, "2026-02-08": 0}))
        self.assertEqual(self.session.request.call_args.kwargs["params"], {"yhdabh": "001", "ts": 30})

    async def test_tiers(self):
        self.respond({"ydxx": [{"jtdw": "1", "sdl": "10", "zhdj": ".5", "zdf": "5"}], "hjdf": "5"})
        value, attrs = await self.api.tiered_bill()
        self.assertEqual(value, 5)
        self.assertEqual(attrs["tiers"][0]["price"], 0.5)
        self.respond({"ydxx": []})
        with self.assertRaises(ValueError):
            await self.api.tiered_bill()

    async def test_non_tier_meter(self):
        data = {"ydxx": [{"month": "01", "jtdw": "", "sdl": None}], "djmc": "", "dqdw": "1"}
        value, attrs = mdej.tier_rows(data, "202611")
        self.assertEqual(value, 0)
        self.assertEqual(attrs["tiers"][0]["tier"], 0)
        self.assertEqual(attrs["current_price"], 0)
        with self.assertRaises((ValueError, KeyError)):
            mdej.tier_rows({**data, "hjdf": "1.2"}, "202611")

    async def test_history(self):
        self.respond({"df": list(range(12)), "dl": [1] * 12, "bqdf": "2", "bqdl": "3"})
        for month in (1, 7, 12):
            with patch.object(mdej, "datetime") as clock, patch.object(mdej.asyncio, "sleep"):
                clock.now.return_value = datetime(2026, month, 1)
                value, attrs = await self.api.history()
            self.assertEqual(len(attrs), 13)
            self.assertEqual(attrs[f"2025{month:02}"]["bill"], month - 1)
            self.assertEqual(value, 2)
            self.assertEqual(attrs["current"]["consumption"], "3")

    @unittest.skipUnless(importlib.util.find_spec("Crypto"), "需安装组件依赖 pycryptodome")
    async def test_login_and_balance(self):
        import base64
        import os
        from Crypto.PublicKey import RSA

        public = RSA.generate(2048).public_key().export_key(format="DER")
        api = mdej.MeterAPI(self.session, account="001")
        self.response.json.side_effect = [
            {"data": base64.b64encode(public).decode()},
            {"code": 0, "data": {"token": "test"}},
            {"code": 0, "data": {"syje": "-0.50"}},
        ]
        with patch.object(mdej.asyncio, "sleep"):
            await api.login("test", "dummy")
        self.assertEqual(api.token, "test")
        self.assertEqual((await api.balance(os.urandom(16)))[0], -0.5)
        args = self.session.request.call_args.kwargs
        self.assertEqual(args["headers"]["hlwyy-Token"], "test")
        self.assertNotEqual(args["params"]["yhdabh"], "001")
