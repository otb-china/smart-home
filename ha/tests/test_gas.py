"""中燃在线离线回放，所有响应均为合成数据。"""

from datetime import datetime
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, MagicMock

spec = importlib.util.spec_from_file_location(
    "gas", Path(__file__).parents[1] / "custom_components/qiguang_gas/api.py")
gas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gas)


class GasTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.session = MagicMock()
        self.client = gas.GasClient(self.session)
        self.response = self.session.post.return_value.__aenter__.return_value
        self.response.status = 200
        self.response.json = AsyncMock()

    async def test_sms_then_accounts(self):
        self.response.json.side_effect = [
            {"status": "1"}, {"status": 1, "data": {"data": {"id": 3}, "masToken": "mock"}},
            {"status": 1, "data": [{"custCode": "001", "custName": "甲"}, {"custCode": "002"}]},
        ]
        await self.client.send_sms("demo", "mock")
        await self.client.login("demo", "mock")
        self.assertEqual(await self.client.accounts(), {"001": "甲", "002": ""})
        args = self.session.post.call_args.kwargs
        self.assertEqual(args["headers"]["userId"], "3")
        self.assertFalse(args["allow_redirects"])

    async def test_expired(self):
        self.client.credentials = {"userId": "1"}
        self.response.json.return_value = {"status": "255", "message": "private"}
        with self.assertRaises(gas.AuthExpired) as err:
            await self.client.read("001")
        self.assertNotIn("private", str(err.exception))

    async def test_unbound(self):
        self.client.accounts = AsyncMock(return_value={"002": "乙"})
        with self.assertRaises(gas.AuthExpired):
            await self.client.read("001")
        self.session.post.assert_not_called()

    async def test_history(self):
        self.client.post = AsyncMock(side_effect=[
            {"data": [{"recordMonth": "2025-12", "curQty": "3", "receivable": "0.00", "received": "6"}]},
            {"data": {"payGasCheckList": [{"period": "202601", "curQty": 0, "receivable": 0}]}},
        ])
        result = await self.client.bills("001", datetime(2026, 1, 5))
        calls = self.client.post.call_args_list
        self.assertEqual([(c.args[1]["startTime"], c.args[1]["endTime"]) for c in calls],
                         [("202502", "202512"), ("202601", "202601")])
        self.assertEqual(result["202512"], {"usage": 3, "amount": 6})
        self.assertEqual(result["202601"]["usage"], 0)

    async def test_optional_failures(self):
        self.client.accounts = AsyncMock(return_value={"001": "甲"})
        self.client.detail = AsyncMock(return_value={"countMoney": "0", "qtyMeterBalance": 5})
        self.client.bills = AsyncMock(side_effect=gas.InvalidResponse)
        data = await self.client.read("001")
        self.assertEqual(data["balance"], 0)
        self.assertIsNone(data["arrears"])
        self.assertNotIn("amount", data)
        self.assertNotIn("remaining", data)
        self.session.post.assert_not_called()

    async def test_snapshot(self):
        info = {"meterType": "02", "cardType": "2800", "subCardType": "12", "cardNo": "abcd"}
        row = {"effeGas": "3.6", "unit": "元", "dataTime": "2026-01-01 09:00:00"}
        self.client.post = AsyncMock(return_value={"data": row})
        self.assertEqual(await self.client.snapshot(info), {})
        row["unit"] = "m³"
        data = await self.client.snapshot(info)
        self.assertEqual(data["remaining"], 3.6)
        self.assertTrue(data["reported_at"].endswith("+08:00"))
        del row["dataTime"]
        self.assertEqual(await self.client.snapshot(info), {})

    def test_bad_bill(self):
        for value in (None, "NaN", False):
            with self.assertRaises(gas.InvalidResponse):
                gas._parse_bill_items([{"recordMonth": "202612", "curQty": value, "receivable": 1}])
