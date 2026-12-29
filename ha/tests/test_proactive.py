"""Replay opted-in and disabled household reminders without invoking HA."""
from copy import deepcopy
from datetime import datetime, timedelta
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "rules", Path(__file__).parents[1] / "custom_components/qiguang_energy/reminder_rules.py")
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)


class ReminderTest(unittest.TestCase):
    def setUp(self):
        self.config = deepcopy(rules.DEFAULTS)
        self.now = datetime(2026, 12, 28, 10)

    def test_opt_in(self):
        for kind in rules.KINDS:
            self.assertFalse(self.config["groups"][kind]["enabled"])
            self.config["groups"][kind]["targets"] = ["one"]
            self.config["groups"][kind]["enabled"] = True
            self.assertFalse(rules.allowed(self.config, kind, "one"))
        self.config["enabled"] = True
        self.assertFalse(rules.allowed(self.config, "offline", "other"))
        self.assertTrue(rules.allowed(self.config, "energy", "one"))
        self.config["groups"]["energy"]["enabled"] = False
        self.assertFalse(rules.allowed(self.config, "energy", "one"))

    def test_quiet(self):
        for hour, expected in [(22, True), (0, True), (6, True), (7, False), (21, False)]:
            self.assertEqual(rules.quiet(self.config, self.now.replace(hour=hour)), expected)
        self.config.update(start="09:00", end="12:00")
        self.assertTrue(rules.quiet(self.config, self.now))
        self.config.update(end="09:00")
        self.assertFalse(rules.quiet(self.config, self.now))

    def test_delay_and_recovery(self):
        state = {}
        def check(minutes, message="持续加热"):
            return rules.due(self.config, "running", state, message, self.now + timedelta(minutes=minutes))
        self.assertFalse(check(0))
        self.assertFalse(check(119))
        self.assertTrue(check(120))
        state["sent"] = (self.now + timedelta(minutes=120)).timestamp()
        self.assertFalse(check(121))
        self.assertTrue(check(1560))
        self.assertFalse(check(1561, ""))
        self.assertFalse(check(1562))
        self.assertFalse(check(1640, None))
        self.assertFalse(check(1682))

    def test_readings(self):
        self.assertFalse(rules.condition("offline", [("", "unknown"), ("", "unavailable")]))
        self.assertTrue(rules.condition("offline", [("", "unavailable")]))
        self.assertFalse(rules.condition("running", [("", "保温")]))
        self.assertTrue(rules.condition("running", [("", "cleaning")]))
        self.assertTrue(rules.condition("battery", [("门锁锂电池", "20")]))
        self.assertFalse(rules.condition("battery", [("干电池", "12")]))
        self.assertTrue(rules.condition("battery", [("干电池", "5")]))
        # 有精确百分比读数时，不因厂商硬编码 20% binary_sensor 误报
        self.assertEqual(rules.condition("battery", [("电池电量", "12"), ("电量低", "on")]), "")
        self.assertTrue(rules.condition("battery", [("电量低", "on")]))
        self.assertTrue(rules.condition("battery", [("电量", "18")], device_name="小科", platform="ecovacs"))
        custom = {**self.config, "lithium": 15, "dry": 10, "supply": 10}
        self.assertEqual(rules.condition("battery", [("锂电池", "18")], config=custom), "")
        self.assertTrue(rules.condition("battery", [("锂电池", "15")], config=custom))
        self.assertTrue(rules.condition("battery", [("电池电量", "10")], config=custom))
        self.assertEqual(rules.condition("supply", [("滤芯寿命", "12")], config=custom), "")
        self.assertTrue(rules.condition("supply", [("滤芯寿命", "10")], config=custom))
        strict = {**self.config, "dry": 1, "supply": 0}
        self.assertEqual(rules.condition("battery", [("干电池", "2")], config=strict), "")
        self.assertTrue(rules.condition("battery", [("干电池", "1")], config=strict))
        self.assertEqual(rules.condition("supply", [("滤芯寿命", "3")], config=strict), "")
        self.assertTrue(rules.condition("supply", [("滤芯寿命", "0")], config=strict))
        self.assertTrue(rules.condition("supply", [("", "15")]))
        self.assertFalse(rules.condition("supply", [("", "16")]))
        self.assertIsNone(rules.condition("battery", [("", "unavailable")]))

    def test_finished(self):
        self.assertTrue(rules.completed("冷风1", "程序结束"))
        self.assertTrue(rules.completed("最终脱水", "结束"))
        for old in ("unknown", "unavailable", "待机状态", "程序结束"):
            self.assertFalse(rules.completed(old, "结束"))
        for new in ("暂停", "待机状态", "关机", "预约运行", "unavailable"):
            self.assertFalse(rules.completed("洗涤", new))

    def test_lock_and_station(self):
        for name in ("干电池是否安装", "锂电池安装状态", "锂电池是否高温"):
            self.assertEqual(rules.classify("xiaomi_home", "binary_sensor.lock", name, {}), ["offline"])
        self.assertIn("battery", rules.classify("xiaomi_home", "binary_sensor.low", "电量低", {}))
        for eid, name in (("sewage_box_lifespan", "污水箱寿命"), ("a_lifespan", "Sewage box lifespan"),
                          ("b_lifespan", "手持过滤器寿命")):
            self.assertEqual(rules.classify("ecovacs", "sensor." + eid, name,
                                            {"unit_of_measurement": "%"}), ["offline"])

    def test_capabilities(self):
        self.assertIn("done", rules.classify("haier", "sensor.d_cyclephase", "程序运行节点", {}))
        self.assertNotIn("battery", rules.classify("xiaomi_home", "sensor.b", "电池电压", {}))
        self.assertIn("supply", rules.classify("ecovacs", "sensor.b_lifespan", "主刷寿命", {"unit_of_measurement":"%"}))
        self.assertNotIn("supply", rules.classify("ecovacs", "sensor.b_lifespan", "主刷寿命", {"unit_of_measurement":"h"}))
