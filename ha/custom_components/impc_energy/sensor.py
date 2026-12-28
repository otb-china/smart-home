"""每表独立轮询，单项失败不影响其他读数。"""

from datetime import datetime, timedelta
import logging

from homeassistant.components.sensor import SensorEntity

from . import DOMAIN
from .mdej_api import AuthExpired, TZ

_LOGGER = logging.getLogger(__name__)
SCAN_INTERVAL = timedelta(hours=8)


async def async_setup_entry(hass, entry, async_add_entities):
    api, key = entry.runtime_data
    sensors = [
        MeterSensor(entry, "daily_consumption", "每日电量", api.daily_consumption),
        MeterSensor(entry, "history", "历史电费", api.history),
        MeterSensor(entry, "tiered_bill", "阶梯电费", api.tiered_bill),
        MeterSensor(entry, "balance", "电费余额", lambda: api.balance(key)),
    ]
    if not key or len(key) != 16:
        _LOGGER.error("余额查询缺少有效的 .qiguang_impc.key，请检查 HA 配置目录")
    async_add_entities(sensors, update_before_add=True)


class MeterSensor(SensorEntity):
    def __init__(self, entry, kind, label, fetch):
        self.entry = entry
        self.fetch = fetch
        self.kind = kind
        account = str(entry.data["account_number"])
        name = entry.data.get("account_name") or account
        self._attr_name = f"{label}_{name}"
        self._attr_unique_id = f"{DOMAIN}_{account}_{kind}"
        self.entity_id = f"sensor.{self._attr_unique_id}"
        self._attr_native_unit_of_measurement = "kWh" if kind == "daily_consumption" else "元"
        self._attr_available = False
        self._identity = {"account_name": name, "account_number": account}

    async def async_update(self):
        try:
            value, attrs = await self.fetch()
        except AuthExpired:
            self._attr_available = False
            self.entry.async_start_reauth(self.hass)
            return
        except Exception:
            self._attr_available = False
            _LOGGER.warning("蒙电 %s 暂无有效数据", self.kind)
            return
        self._attr_native_value = value
        self._attr_extra_state_attributes = {
            **self._identity, **attrs, "last_query": datetime.now(TZ).strftime("%Y-%m-%d %H:%M:%S"),
        }
        self._attr_available = True
