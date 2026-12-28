"""栖光维护版蒙电 e 家，沿用 IMPC Energy 的配置和实体标识。"""

from pathlib import Path

from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .mdej_api import AuthExpired, MeterAPI

DOMAIN = "impc_energy"


async def async_setup_entry(hass, entry):
    data = entry.data
    if not data.get("token") or not data.get("username"):
        raise ConfigEntryAuthFailed("请重新登录蒙电e家")
    account = str(data["account_number"])
    api = MeterAPI(async_get_clientsession(hass), data["token"], account)
    try:
        if account not in await api.users():
            raise AuthExpired
    except AuthExpired:
        raise ConfigEntryAuthFailed("请核对绑定户号并重新登录蒙电e家") from None
    except Exception:
        raise ConfigEntryNotReady("暂时无法读取蒙电绑定信息") from None

    path = Path(hass.config.path(".qiguang_impc.key"))
    try:
        key = (await hass.async_add_executor_job(path.read_bytes)).strip()
    except OSError:
        key = None
    entry.runtime_data = (api, key)
    await hass.config_entries.async_forward_entry_setups(entry, ["sensor"])
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, ["sensor"])
