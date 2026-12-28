"""Publish dated IMPC readings without contacting the utility."""
import asyncio
from datetime import datetime
from hashlib import sha256

from homeassistant.components.recorder.models import StatisticData, StatisticMeanType, StatisticMetaData
from homeassistant.components.recorder.statistics import async_add_external_statistics
from homeassistant.const import EVENT_STATE_CHANGED, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.start import async_at_start
from homeassistant.helpers.storage import Store
from homeassistant.util.unit_conversion import EnergyConverter

from .monitor import setup_monitor
from .daily import CST, readings, series

DOMAIN = "qiguang_energy"


async def async_setup(hass, config):
    store = Store(hass, 1, DOMAIN)
    archive = await store.async_load() or {}
    registry = er.async_get(hass)
    lock = asyncio.Lock()
    published = set()

    def is_daily(entity_id):
        entry = registry.async_get(entity_id)
        return (entry and entry.platform == "impc_energy"
                and (entity_id.endswith("_daily_consumption")
                     or "每日" in (entry.original_name or "")
                     or "daily_consumption" in entry.unique_id))

    def meter_key(entity):
        return sha256(str(registry.async_get(entity).unique_id).encode()).hexdigest()[:16]

    schedule = await setup_monitor(hass, registry, archive, meter_key, is_daily)

    async def refresh(now=None):
        async with lock:
            today = datetime.now(CST).date()
            for state in hass.states.async_all("sensor"):
                if state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN) or not is_daily(state.entity_id):
                    continue
                attrs = state.attributes
                key = meter_key(state.entity_id)
                previous = archive.get(key, {})
                days = {**previous, **readings(attrs, today)}
                if not days or (days == previous and key in published):
                    continue
                if days != previous:
                    await store.async_save({**archive, key: days})
                    archive[key] = days
                meta = StatisticMetaData(
                    source=DOMAIN, statistic_id=f"{DOMAIN}:meter_{key}",
                    name=f"蒙电 · 电表 {key[:4]}（日用量）",
                    unit_of_measurement="kWh", unit_class=EnergyConverter.UNIT_CLASS,
                    mean_type=StatisticMeanType.NONE, has_sum=True,
                )
                async_add_external_statistics(hass, meta, [
                    StatisticData(start=start, state=value, sum=value)
                    for start, value in series(days)
                ])
                published.add(key)
                schedule()

    @callback
    def changed(event):
        if event.data["entity_id"].startswith("sensor.") and is_daily(event.data["entity_id"]):
            hass.async_create_task(refresh())

    hass.bus.async_listen(EVENT_STATE_CHANGED, changed)
    async_track_time_change(hass, refresh, hour=0, minute=10, second=0)
    async_at_start(hass, refresh)
    return True
