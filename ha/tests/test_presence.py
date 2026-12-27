"""Offline HA event replay. No network, device calls or live HA required."""
import asyncio
from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path
from types import SimpleNamespace as NS
import unittest
from unittest.mock import MagicMock, patch

ha = MagicMock()
ha.core.callback = lambda fn: fn
spec = importlib.util.spec_from_file_location(
    "guard", Path(__file__).parents[1] / "custom_components/qiguang_presence/__init__.py")
guard = importlib.util.module_from_spec(spec)
with patch.dict("sys.modules", {
    "homeassistant": ha, "homeassistant.core": ha.core, "homeassistant.const": ha.const,
    "homeassistant.helpers": ha.helpers, "homeassistant.helpers.event": ha.helpers.event,
}):
    spec.loader.exec_module(guard)


class PresenceTest(unittest.TestCase):
    def setUp(self):
        self.hass = MagicMock()
        self.timer = {}
        self.listeners = {}
        self.devices = {}
        self.entities = {}
        self.states = {}
        self.hass.states.get.side_effect = self.states.get
        self.hass.data = {"xiaomi_home": {"devices": {"config": []}}}
        self.now = datetime.now(timezone.utc)

        def schedule(_, delay, fn):
            self.timer[fn] = delay
            return lambda: self.timer.pop(fn, None)

        def subscribe(_, ids, fn):
            self.listeners.update(dict.fromkeys(ids, fn))

        guard.async_call_later.side_effect = schedule
        guard.async_track_state_change_event.side_effect = subscribe
        guard.dr.async_get.return_value.async_get.side_effect = self.devices.get
        guard.er.async_get.return_value.entities = self.entities
        self.ids = []
        for n in range(6):
            tag = f"test{n}"
            self.devices[tag] = NS(id=tag, model=guard.MODEL, identifiers={("xiaomi_home", tag)})
            self.hass.data["xiaomi_home"]["devices"]["config"].append(
                NS(model=guard.MODEL, did_tag=tag, did=tag, miot_client=MagicMock()))
            ids = {}
            for (domain, suffix), role in guard.ROLES.items():
                eid = f"{domain}.{tag}{suffix}"
                ids[role] = eid
                self.entities[eid] = NS(platform="xiaomi_home", domain=domain, entity_id=eid,
                                        config_entry_id="config", device_id=tag, disabled_by=None)
                self.states[eid] = NS(state="off" if role == "main" else "unknown",
                                      last_changed=self.now - timedelta(hours=1))
            self.ids.append(ids)
        asyncio.run(guard.async_setup(self.hass, {}))
        self.hass.bus.async_listen_once.call_args.args[1](None)
        self.read = self.hass.data["xiaomi_home"]["devices"]["config"][0].miot_client.request_refresh_prop

    def emit(self, role, value, offset=0, n=0):
        eid = self.ids[n][role]
        old = self.states[eid]
        new = self.states[eid] = NS(state=value, last_changed=self.now + timedelta(seconds=offset))
        self.listeners[eid](NS(data=dict(entity_id=eid, old_state=old, new_state=new)))

    def tick(self, delay):
        fn = next(iter(self.timer))
        self.assertEqual(self.timer.pop(fn), delay)
        fn(None)

    def conflicts(self):
        return self.hass.states.async_set.call_args.args[2]["conflicts"]

    def test_missed_on_then_recovered(self):
        self.assertEqual(len(self.listeners), 24)
        self.emit("on", "2分钟持续有人", -180)
        self.emit("on", "5分钟持续有人", -2)
        self.emit("still", self.now.isoformat())
        self.assertEqual(self.conflicts(), {self.ids[0]["main"]: "off"})
        self.tick(3)
        self.read.assert_called_once_with(did="test0", siid=2, piid=1078)
        self.emit("main", "on", 1)
        self.assertFalse(self.timer or self.conflicts())
        self.hass.services.async_call.assert_not_called()

    def test_stale_and_unavailable(self):
        self.emit("still", (self.now - timedelta(minutes=10)).isoformat())
        self.emit("on", "0分钟持续有人")
        self.emit("main", "unavailable")
        self.emit("on", "5分钟持续有人")
        self.assertFalse(self.timer or self.conflicts())

    def test_missed_off_and_retry_limit(self):
        self.emit("main", "on", -600)
        self.emit("off", "2分钟持续无人")
        self.read.side_effect = RuntimeError()
        with self.assertLogs("guard", level="WARNING"):
            for delay in (3, 30, 120):
                self.tick(delay)
        self.assertFalse(self.timer)
        self.assertEqual(self.conflicts(), {self.ids[0]["main"]: "on"})
        self.emit("on", "5分钟持续有人", 1)
        self.assertFalse(self.conflicts())

    def test_separate_devices_and_cancellation(self):
        self.emit("still", self.now.isoformat())
        self.emit("on", "2", n=5)
        self.emit("main", "on", 1)
        self.assertEqual(self.conflicts(), {self.ids[5]["main"]: "off"})
        self.tick(3)
        self.read.assert_not_called()
