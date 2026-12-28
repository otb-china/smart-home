"""Home Assistant household push preferences. No changes to user automations."""
import asyncio
from copy import deepcopy
import logging
from datetime import timedelta

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .reminder_rules import DEFAULTS, KINDS, allowed, classify, completed, condition, due, quiet

LOGGER = logging.getLogger(__name__)
TIME = vol.All(str, vol.Match(r"^(?:[01]\d|2[0-3]):[0-5]\d$"))
GROUP = {vol.Required("enabled"): bool, vol.Required("targets"): vol.All([str], vol.Length(max=300))}
SCHEMA = {
    vol.Required("enabled"): bool, vol.Required("groups"): {vol.Required(k): GROUP for k in KINDS},
    vol.Required("start"): TIME, vol.Required("end"): TIME,
    vol.Required("interval"): vol.In([6, 12, 24, 72]),
    vol.Required("running"): vol.In([60, 120, 180, 240]),
    vol.Required("offline"): vol.In([30, 60, 120, 360]),
    vol.Optional("lithium", default=20): vol.In([10, 15, 20, 30]),
    vol.Optional("dry", default=5): vol.In([1, 3, 5, 10, 15]),
    vol.Optional("supply", default=15): vol.In([0, 5, 10, 15, 20]),
}
TITLES = dict(done="程序完成", running="运行时间较长", battery="电量偏低",
              supply="耗材提醒", offline="设备离线", energy="用电异常")


async def setup_proactive(hass, registry, is_daily):
    store = Store(hass, 1, "qiguang_proactive")
    saved = await store.async_load() or {}
    config = {**deepcopy(DEFAULTS), **saved.get("config", {})}
    revision = saved.get("revision", 0)
    history = saved.get("history", {})
    for record in history.values():
        record.pop("since", None)
    devices = dr.async_get(hass)
    lock = asyncio.Lock()

    def catalog():
        result = {kind: {} for kind in KINDS}
        for state in hass.states.async_all():
            eid = state.entity_id
            entry = registry.async_get(eid)
            if not entry or entry.disabled_by:
                continue
            if is_daily(eid):
                result["energy"][eid] = [eid]
                continue
            if not entry.device_id or entry.platform not in (
                "haier", "xiaomi_home", "ecovacs", "midea_auto_cloud"
            ):
                continue
            name = entry.original_name or entry.name or ""
            for kind in classify(entry.platform, eid, name, state.attributes):
                result[kind].setdefault(entry.device_id, []).append(eid)
            if entry.platform == "haier" and eid.endswith("_runningmode") and eid.startswith("sensor."):
                result["running"].setdefault(entry.device_id, []).append(eid)
        for key, entities in list(result["running"].items()):
            if key not in result["done"] and all(e.endswith("_runningmode") for e in entities):
                del result["running"][key]
        return result

    def label(key):
        device = devices.async_get(key)
        return (device.name_by_user or device.name or "设备")[:36] if device else "设备"

    def persist():
        return {"config": config, "history": history, "revision": revision}

    async def notify(kind, key, message, tag=None, title=None):
        async with lock:
            now = dt_util.now()
            if not allowed(config, kind, key) or quiet(config, now):
                return
            record = history.setdefault(kind + ":" + key, {})
            if kind == "done" and now.timestamp() - record.get("sent", 0) < 300:
                return
            if tag and record.get("tag") == tag:
                return
            if tag:
                record["tag"] = tag
            record["sent"] = now.timestamp()
            await store.async_save(persist())
        if not allowed(config, kind, key) or quiet(config, dt_util.now()):
            return
        try:
            response = await hass.services.async_call(
                "rest_command", "qiguang_push",
                {"title": f"{title or label(key)} · {TITLES[kind]}", "body": message[:170]},
                blocking=True, return_response=True)
            if not response or not 200 <= response.get("status", 0) < 300:
                raise ValueError("Push rejected")
        except Exception:
            LOGGER.warning("Proactive push failed: %s", kind)

    async def poll(_):
        if not config["enabled"] or lock.locked():
            return
        sources = catalog()
        for kind in ("running", "offline", "battery", "supply"):
            for key in config["groups"][kind]["targets"]:
                if not allowed(config, kind, key):
                    continue
                items = []
                platform = ""
                for eid in sources[kind].get(key, []):
                    state = hass.states.get(eid)
                    entry = registry.async_get(eid)
                    if state and entry:
                        if not platform:
                            platform = entry.platform or ""
                        items.append((entry.original_name or TITLES[kind], state.state))
                message = condition(kind, items, config=config, device_name=label(key), platform=platform)
                if kind == "running" and message and key in sources["offline"]:
                    power = [eid for eid in sources["offline"][key]
                             if eid.startswith("switch.") and eid.endswith("_onoffstatus")]
                    if power and not any(hass.states.is_state(eid, "on") for eid in power):
                        message = ""
                record = history.setdefault(kind + ":" + key, {})
                if due(config, kind, record, message, dt_util.now()):
                    if kind in ("running", "offline"):
                        message += f"已达 {config[kind]} 分钟"
                    await notify(kind, key, message)

    @callback
    def changed(event):
        if not config["enabled"] or not config["groups"]["done"]["enabled"]:
            return
        eid = event.data["entity_id"]
        if not eid.endswith("_cyclephase"):
            return
        entry = registry.async_get(eid)
        old, new = event.data["old_state"], event.data["new_state"]
        if (entry and entry.platform == "haier" and old and new and
                allowed(config, "done", entry.device_id) and completed(old.state, new.state)
                and not quiet(config, dt_util.now())):
            hass.async_create_task(notify("done", entry.device_id, "程序已结束，请及时取衣",
                                         new.last_changed.isoformat()))

    @websocket_api.websocket_command({
        vol.Required("type"): "qiguang_energy/proactive",
        vol.Optional("config"): SCHEMA,
        vol.Optional("revision"): int,
    })
    @websocket_api.async_response
    async def preferences(hass, connection, msg):
        nonlocal config, history, revision
        if not connection.user.is_admin:
            connection.send_error(msg["id"], "unauthorized", "需要管理员权限")
            return
        async with lock:
            sources = catalog()
            if "config" in msg:
                if msg.get("revision") != revision:
                    connection.send_error(msg["id"], "conflict", "设置已更新")
                    return
                updated = msg["config"]
                for kind, group in updated["groups"].items():
                    targets = group["targets"]
                    existing = config["groups"][kind]["targets"]
                    if (len(set(targets)) != len(targets) or
                            any(t not in sources[kind] and t not in existing for t in targets)):
                        connection.send_error(msg["id"], "invalid_target", "请刷新设备列表")
                        return
                kept = {}
                for name, record in history.items():
                    kind, key = name.split(":", 1)
                    if allowed(updated, kind, key):
                        kept[name] = record
                await store.async_save({"config": updated, "history": kept, "revision": revision + 1})
                revision += 1
                config, history = updated, kept
            connection.send_result(msg["id"], {
                "config": config, "revision": revision, "targets": {k: list(v) for k, v in sources.items()}
            })

    websocket_api.async_register_command(hass, preferences)
    hass.bus.async_listen(EVENT_STATE_CHANGED, changed)
    async_track_time_interval(hass, poll, timedelta(minutes=1))
    return notify
