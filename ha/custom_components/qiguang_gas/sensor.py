"""只发布读数，不向设备属性写入个人资料。"""

from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import DOMAIN

SENSORS = {
    "balance": ("账户余额", "元", "mdi:wallet"),
    "arrears": ("欠费金额", "元", "mdi:receipt-text"),
    "reading": ("最近抄表读数", "m³", "mdi:meter-gas"),
    "remaining": ("表内余气", "m³", "mdi:gas-cylinder"),
    "usage": ("最近账期用气量", "m³", "mdi:fire"),
    "amount": ("最近账期燃气费", "元", "mdi:cash"),
}


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities(GasSensor(entry, key) for key in SENSORS)


class GasSensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True

    def __init__(self, entry, key):
        super().__init__(entry.runtime_data)
        self.key = key
        self._attr_name, self._attr_native_unit_of_measurement, self._attr_icon = SENSORS[key]
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = {"identifiers": {(DOMAIN, entry.entry_id)}, "name": entry.title,
                                  "manufacturer": "中燃在线"}

    @property
    def available(self):
        return super().available and self.native_value is not None

    @property
    def native_value(self):
        return self.coordinator.data.get(self.key)

    @property
    def extra_state_attributes(self):
        data = self.coordinator.data
        fields = {"reading": ("read_at",), "remaining": ("reported_at",),
                  "usage": ("month", "history"), "amount": ("month",)}
        return {k: data[k] for k in fields.get(self.key, ()) if data.get(k) is not None}
