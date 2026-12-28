"""用户在 HA 内完成图形验证和短信登录。验证码只短暂保留在内存中。"""

import asyncio
import re
import secrets

import aiohttp
from aiohttp import web
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.components.http import HomeAssistantView
from homeassistant.helpers.selector import SelectSelector, SelectSelectorConfig

from . import DOMAIN
from .api import GasClient

IMAGES = DOMAIN + "_images"


class CaptchaView(HomeAssistantView):
    """短时随机路径只返回验证码图片，不含手机号及会话信息。"""

    url = "/api/qiguang_gas/captcha/{ticket}"
    name = "api:qiguang_gas:captcha"
    requires_auth = False

    def __init__(self, images):
        self.images = images

    async def get(self, request, ticket):
        if ticket not in self.images:
            raise web.HTTPNotFound
        return web.Response(body=self.images[ticket], content_type="image/png",
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


class GasFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1
    session = None
    ticket = None
    expiry = None
    target = None

    def clear_image(self):
        if self.ticket:
            self.hass.data[IMAGES].pop(self.ticket, None)
            self.ticket = None

    async def close(self):
        self.clear_image()
        if self.expiry:
            self.expiry.cancel()
            self.expiry = None
        if self.session:
            await self.session.close()
            self.session = None

    async def async_step_reauth(self, entry_data):
        self.target = self._get_reauth_entry()
        return await self.async_step_user()

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            self.mobile = user_input["mobile"].strip()
            if re.fullmatch(r"1[0-9]{10}", self.mobile):
                await self.close()
                self.session = aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar())
                self.client = GasClient(self.session)
                self.expiry = asyncio.get_running_loop().call_later(
                    600, lambda: self.hass.async_create_task(self.close()))
                return await self.async_step_captcha()
            errors["base"] = "invalid_mobile"
        return self.async_show_form(step_id="user", errors=errors,
                                    data_schema=vol.Schema({vol.Required("mobile"): str}))

    async def async_step_captcha(self, user_input=None):
        self.clear_image()
        if not self.session:
            return self.async_abort(reason="expired")
        errors = {}
        # 可选输入允许用户留空换图，不触发短信。
        code = ((user_input or {}).get("captcha") or "").strip()
        if code:
            try:
                await self.client.send_sms(self.mobile, code)
            except Exception:
                errors["base"] = "sms_failed"
            else:
                return await self.async_step_sms()
        try:
            image = await self.client.captcha(self.mobile)
        except Exception:
            await self.close()
            return self.async_abort(reason="cannot_connect")
        if IMAGES not in self.hass.data:
            self.hass.data[IMAGES] = {}
            self.hass.http.register_view(CaptchaView(self.hass.data[IMAGES]))
        images = self.hass.data[IMAGES]
        self.ticket = secrets.token_urlsafe(32)
        images[self.ticket] = image
        asyncio.get_running_loop().call_later(180, images.pop, self.ticket, None)
        return self.async_show_form(
            step_id="captcha", errors=errors,
            description_placeholders={"url": CaptchaView.url.format(ticket=self.ticket)},
            data_schema=vol.Schema({vol.Optional("captcha"): str}),
        )

    async def async_step_sms(self, user_input=None):
        if not self.session:
            return self.async_abort(reason="expired")
        errors = {}
        if user_input is not None:
            try:
                await self.client.login(self.mobile, user_input["sms"].strip())
            except Exception:
                errors["base"] = "invalid_sms"
            else:
                try:
                    self.accounts = list(await self.client.accounts())
                except Exception:
                    return self.async_abort(reason="cannot_connect")
                finally:
                    await self.close()
                if not self.accounts:
                    return self.async_abort(reason="no_accounts")
                if self.target:
                    if self.target.data["account"] not in self.accounts:
                        return self.async_abort(reason="wrong_account")
                    return self.async_update_reload_and_abort(
                        self.target, data_updates={"credentials": self.client.credentials})
                return await self.async_step_account()
        return self.async_show_form(step_id="sms", errors=errors,
                                    data_schema=vol.Schema({vol.Required("sms"): str}))

    async def async_step_account(self, user_input=None):
        if user_input is None and len(self.accounts) > 1:
            options = [{"value": str(i), "label": f"燃气户 {i + 1} · 尾号 {code[-4:]}"}
                       for i, code in enumerate(self.accounts)]
            return self.async_show_form(step_id="account", data_schema=vol.Schema({
                vol.Required("index"): SelectSelector(SelectSelectorConfig(options=options)),
            }))
        index = user_input["index"] if user_input else "0"
        if index not in {str(i) for i in range(len(self.accounts))}:
            return self.async_abort(reason="wrong_account")
        account = self.accounts[int(index)]
        await self.async_set_unique_id(account)
        self._abort_if_unique_id_configured()
        return self.async_create_entry(
            title=f"中燃在线 · {account[-4:]}",
            data={"account": account, "credentials": self.client.credentials},
        )
