"""Reconcile conflicting Xiaomi presence reports without writing device states."""
from datetime import datetime, timezone
import logging
import re

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_state_change_event

CONFIG_SCHEMA = cv.empty_config_schema("qiguang_presence")
_LOGGER = logging.getLogger(__name__)
STATUS = "sensor.qiguang_presence_guard"
XIAOMI = "xiaomi_home"
MODEL = "xiaomi.sensor_occupy.03"
ROLES = {
    ("binary_sensor", "_occupancy_status_p_2_1078"): "main",
    ("sensor", "_has_someone_duration_p_2_1081"): "on",
    ("sensor", "_no_one_duration_p_2_1082"): "off",
    ("event", "_customized_event_1_e_5_1022"): "still",
}


def bindings(hass):
    devices = dr.async_get(hass)
    groups = {}
    for entry in er.async_get(hass).entities.values():
        if entry.platform != XIAOMI or not entry.device_id or entry.disabled_by:
            continue
        device = devices.async_get(entry.device_id)
        if not device or device.model != MODEL:
            continue
        for (domain, suffix), role in ROLES.items():
            if entry.domain == domain and entry.entity_id.endswith(suffix):
                group = groups.setdefault((entry.config_entry_id, device.id), {})
                group.setdefault(role, []).append(entry.entity_id)
    for key, group in groups.items():
        if len(group.get("main", [])) == 1 and all(len(ids) == 1 for ids in group.values()):
            yield key, {role: ids[0] for role, ids in group.items()}


def request_read(hass, key):
    # Resolve again after integration reloads. Never cache a stale client.
    config_id, device_id = key
    registered = dr.async_get(hass).async_get(device_id)
    if not registered or registered.model != MODEL:
        return False
    devices = hass.data.get(XIAOMI, {}).get("devices", {}).get(config_id, [])
    matched = [d for d in devices if d.model == MODEL
               and (XIAOMI, d.did_tag) in registered.identifiers]
    if len(matched) != 1:
        return False
    device = matched[0]
    device.miot_client.request_refresh_prop(did=device.did, siid=2, piid=1078)
    return True


def evidence(role, state, now):
    if role == "still":
        try:
            stamp = datetime.fromisoformat(state.state.replace("Z", "+00:00"))
        except ValueError:
            return None
        if stamp.tzinfo and 0 <= (now - stamp).total_seconds() <= 90:
            return "on", stamp
    elif role in ("on", "off"):
        label = "有人" if role == "on" else "无人"
        if re.fullmatch(r"[1-9]\d*(?:分钟持续" + label + r")?", state.state):
            return role, state.last_changed
    return None


async def async_setup(hass, config):
    monitored = []
    conflicts = {}
    pending = {}
    latest = {}

    @callback
    def publish():
        hass.states.async_set(STATUS, str(len(conflicts)), {
            "friendly_name": "栖光感应待复核", "conflicts": dict(conflicts),
            "monitored": len(monitored),
        })

    @callback
    def clear(main):
        if main in pending:
            pending.pop(main)()
        if conflicts.pop(main, None) is not None:
            publish()

    def watch(key, ids):
        main = ids["main"]
        roles = {eid: role for role, eid in ids.items()}

        @callback
        def schedule(delay, remaining):
            @callback
            def retry(_now):
                pending.pop(main, None)
                current = hass.states.get(main)
                if not current or current.state != conflicts.get(main):
                    clear(main)
                    return
                try:
                    if not request_read(hass, key):
                        _LOGGER.warning("感应复核未匹配到唯一的小米设备")
                except Exception as error:
                    _LOGGER.warning("小米感应重读失败 (%s)", type(error).__name__)
                if main in conflicts and remaining:
                    schedule(remaining[0], remaining[1:])

            pending[main] = async_call_later(hass, delay, retry)

        @callback
        def changed(event):
            new = event.data["new_state"]
            old = event.data["old_state"]
            role = roles[event.data["entity_id"]]
            if role == "main":
                if not new or not old or new.state != old.state:
                    clear(main)
                return
            if not new or not old or new.state == old.state or old.state == "unavailable":
                return
            current = hass.states.get(main)
            if not current or current.state not in ("on", "off"):
                return
            now = datetime.now(timezone.utc)
            result = evidence(role, new, now)
            if not result:
                return
            expected, stamp = result
            if stamp <= max(current.last_changed, latest.get(main, current.last_changed)):
                return
            latest[main] = stamp
            if current.state == expected:
                clear(main)
                return
            if main not in conflicts:
                conflicts[main] = current.state
                publish()
            if main not in pending:
                schedule(3, (30, 120))

        async_track_state_change_event(hass, list(roles), changed)

    @callback
    def start(_event):
        for key, ids in bindings(hass):
            watch(key, ids)
            monitored.append(ids["main"])
        publish()
        if not monitored:
            _LOGGER.warning("未找到适用的小米人在传感器")

    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, start)
    return True
