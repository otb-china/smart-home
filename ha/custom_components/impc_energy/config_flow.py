"""通过蒙电账号发现所有电表，沿用已有条目，重新认证时只更新令牌。"""

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig, TextSelectorType

from . import DOMAIN
from .mdej_api import MeterAPI

PASSWORD = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))


class IMPCConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            username = user_input["username"].strip()
            api = MeterAPI(async_get_clientsession(self.hass))
            try:
                await api.login(username, user_input["password"])
                users = await api.users()
            except Exception:
                errors["base"] = "login_failed"
            else:
                created = False
                for account, name in users.items():
                    result = await self.hass.config_entries.flow.async_init(
                        DOMAIN, context={"source": "import"},
                        data={"username": username, "token": api.token,
                              "account_number": account, "account_name": name},
                    )
                    created |= result["type"] == "create_entry"
                return self.async_abort(reason="initialization_completed" if created else "already_configured")
        return self.async_show_form(
            step_id="user", errors=errors,
            data_schema=vol.Schema({vol.Required("username"): str, vol.Required("password"): PASSWORD}),
        )

    async def async_step_import(self, import_data):
        account = import_data["account_number"]
        await self.async_set_unique_id(account)
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title="内蒙电网：" + (import_data["account_name"] or account), data=import_data)

    async def async_step_reauth(self, entry_data):
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input=None):
        errors = {}
        if user_input is not None:
            entry = self._get_reauth_entry()
            username = entry.data["username"]
            api = MeterAPI(async_get_clientsession(self.hass))
            try:
                await api.login(username, user_input["password"])
                users = await api.users()
                if str(entry.data["account_number"]) not in users:
                    raise ValueError
            except Exception:
                errors["base"] = "login_failed"
            else:
                manager = self.hass.config_entries
                for target in manager.async_entries(DOMAIN):
                    if target.data.get("username") != username or str(target.data["account_number"]) not in users:
                        continue
                    data = {**target.data, "token": api.token}
                    data.pop("login_payload", None)
                    manager.async_update_entry(target, data=data)
                    await manager.async_reload(target.entry_id)
                return self.async_abort(reason="reauth_successful")
        return self.async_show_form(
            step_id="reauth_confirm", errors=errors,
            data_schema=vol.Schema({vol.Required("password"): PASSWORD}),
        )
