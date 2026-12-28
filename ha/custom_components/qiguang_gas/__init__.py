"""栖光 · 中燃在线。"""

from datetime import timedelta
import logging

from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import AuthExpired, GasClient

DOMAIN = "qiguang_gas"


async def async_setup_entry(hass, entry):
    client = GasClient(async_get_clientsession(hass), entry.data["credentials"])

    async def update():
        try:
            return await client.read(entry.data["account"])
        except AuthExpired:
            raise ConfigEntryAuthFailed("请核对中燃在线绑定并重新登录") from None
        except Exception:
            raise UpdateFailed("中燃在线查询失败") from None

    coordinator = DataUpdateCoordinator(
        hass, logging.getLogger(__name__), name=DOMAIN, config_entry=entry,
        update_method=update, update_interval=timedelta(hours=6),
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, ["sensor"])
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, ["sensor"])
