"""Share meter archives and appliance history with the authenticated dashboard."""
import asyncio
import logging
from copy import deepcopy
from datetime import datetime, timedelta

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store

from .daily import CST
from .proactive import setup_proactive
from .insights import anomaly, evaluate, number, wash

COUNTERS = ("totalwashcycle", "totalwaterused", "totalelectricityused")
LOGGER = logging.getLogger(__name__)


async def setup_monitor(hass, registry, archive, meter_key, is_daily):
    store = Store(hass, 1, "qiguang_energy_monitor")
    data = await store.async_load() or {"meters": {}, "washers": {}}
    lock = asyncio.Lock()
    cancel = None
    proactive = await setup_proactive(hass, registry, is_daily)

    def sources():
        meters, washers, balances = {}, {}, {}
        for state in hass.states.async_all("sensor"):
            entity = state.entity_id
            entry = registry.async_get(entity)
            if not entry:
                continue
            if entry.platform == "impc_energy":
                if is_daily(entity):
                    meters[entity] = meter_key(entity)
                elif entity.endswith("_balance") or "电费余额" in (entry.original_name or ""):
                    balances[entry.config_entry_id] = number(state.state)
            elif entry.platform == "haier" and entry.device_id:
                field = entity.split("_")[-1]
                if field in COUNTERS:
                    washers.setdefault(entry.device_id, {})[field] = state.state
        return meters, washers, balances

    async def update(_):
        nonlocal cancel
        cancel = None
        async with lock:
            previous = deepcopy(data)
            meters, washers, balances = sources()
            now = datetime.now(CST)
            pending = []
            unusual = []
            for entity, key in meters.items():
                settings = data["meters"].setdefault(key, {})
                amount = balances.get(registry.async_get(entity).config_entry_id)
                days = archive.get(key, {})
                previous_day = settings.get("last")
                messages = evaluate(settings, days, amount, now.date())
                yesterday = (now.date() - timedelta(days=1)).isoformat()
                if (not settings.get("enabled") and previous_day and
                        previous_day < yesterday and yesterday in days):
                    text = anomaly(days, yesterday, settings.get("limit", 100))
                    if text:
                        unusual.append((entity, f"{yesterday} {text}", yesterday,
                                        settings.get("label", f"电表 {key[:4]}")))
                if messages:
                    pending.append((key, messages))
            for device, fields in washers.items():
                if all(field in fields for field in COUNTERS):
                    old = data["washers"].get(device, {})
                    data["washers"][device] = wash(old, [fields[k] for k in COUNTERS], now)
            if previous != data:
                await store.async_save(data)
        for args in unusual:
            await proactive("energy", *args)
        for key, messages in pending:
            prefs = data["meters"][key]
            if not prefs.get("enabled"):
                continue
            try:
                response = await hass.services.async_call(
                    "rest_command", "qiguang_push",
                    {"title": prefs.get("label", "电表") + " · 能耗提醒", "body": "，".join(messages)},
                    blocking=True, return_response=True)
                if not response or not 200 <= response.get("status", 0) < 300:
                    raise ValueError("Push rejected")
            except Exception:
                LOGGER.warning("Energy notification failed")
                prefs["failure"] = now.date().isoformat()
            else:
                prefs.pop("failure", None)
            await store.async_save(data)

    @callback
    def schedule(event=None):
        nonlocal cancel
        if event:
            entity = event.data["entity_id"]
            if not entity.startswith("sensor."):
                return
            entry = registry.async_get(entity)
            if not entry or not (entry.platform == "impc_energy" or
                                 (entry.platform == "haier" and entity.endswith(COUNTERS))):
                return
        if cancel:
            cancel()
        cancel = async_call_later(hass, 15, update)

    @websocket_api.websocket_command({vol.Required("type"): "qiguang_energy/summary"})
    @callback
    def summary(hass, connection, msg):
        if not connection.user.is_admin:
            connection.send_error(msg["id"], "unauthorized", "需要管理员权限")
            return
        meters, washers, _ = sources()
        connection.send_result(msg["id"], {
            "meters": {entity: {**data["meters"].get(key, {}), "days": archive.get(key, {})}
                       for entity, key in meters.items()},
            "washers": {key: data["washers"].get(key, {}).get("rows", [])
                        for key, fields in washers.items() if "totalwashcycle" in fields},
        })

    @websocket_api.websocket_command({
        vol.Required("type"): "qiguang_energy/settings",
        vol.Required("entity"): str,
        vol.Required("enabled"): bool,
        vol.Required("limit"): vol.In([50, 100, 150, 200]),
        vol.Required("minimum"): vol.In([10, 20, 50, 100]),
        vol.Required("label"): vol.All(str, vol.Length(min=1, max=24)),
    })
    @websocket_api.async_response
    async def settings(hass, connection, msg):
        if not connection.user.is_admin:
            connection.send_error(msg["id"], "unauthorized", "需要管理员权限")
            return
        async with lock:
            meters, _, balances = sources()
            entity = msg["entity"]
            if entity not in meters:
                connection.send_error(msg["id"], "not_found", "电表不可用")
                return
            key = meters[entity]
            record = {**data["meters"].get(key, {}),
                      **{k: msg[k] for k in ("enabled", "limit", "minimum", "label")}}
            balance = balances.get(registry.async_get(entity).config_entry_id)
            if balance is not None:
                record["low"] = balance < record["minimum"]
            if not record["enabled"]:
                record.pop("failure", None)
            await store.async_save({**data, "meters": {**data["meters"], key: record}})
            data["meters"][key] = record
            connection.send_result(msg["id"], True)

    websocket_api.async_register_command(hass, summary)
    websocket_api.async_register_command(hass, settings)
    hass.bus.async_listen(EVENT_STATE_CHANGED, schedule)
    async_at_started(hass, lambda _: schedule())
    return schedule
