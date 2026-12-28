"""蒙电 e 家只读接口，基于 NiaoBlush/impc_energy（MIT，见 LICENSE）。"""

import asyncio
import base64
from datetime import datetime, timedelta, timezone
import json
import math

BASE = "https://mdej.impc.com.cn/hlwyy/business-"
TZ = timezone(timedelta(hours=8))


class AuthExpired(Exception):
    """需要在 HA 中重新登录。"""


def number(value):
    if isinstance(value, bool):
        raise ValueError
    result = float(value)
    if not math.isfinite(result):
        raise ValueError
    return result


def daily_rows(rows):
    readings = {}
    for row in rows:
        try:
            day = datetime.strptime(row["rq"], "%Y/%m/%d").date().isoformat()
            amount = number(row["dl"])
        except (KeyError, ValueError, TypeError):
            continue
        if amount >= 0:
            readings[day] = amount
    if not readings:
        raise ValueError("无有效日用电数据")
    return readings[max(readings)], readings


def tier_rows(data, month):
    rows = data["ydxx"]
    # 非阶梯表会返回一行空档位。仅在整行与汇总均无计费值时沿用原版零占位。
    if len(rows) == 1 and not data.get("djmc"):
        row = rows[0]
        fields = ("dqdj", "zsdl", "hjdf", "jtcedf")
        if (all(number(row.get(k) or 0) == 0 for k in ("jtdw", "sdl", "zhdj", "zdf"))
                and all(number(data.get(k) or 0) == 0 for k in fields)):
            rows = [dict(row, jtdw=0, sdl=0, zhdj=0, zdf=0)]
            data = {**data, **dict.fromkeys(fields, 0)}
    tiers = []
    for row in rows:
        tier = int(row["jtdw"])
        tiers.append({
            "tier": tier, "tier_name": {1: "第一阶梯", 2: "第二阶梯", 3: "第三阶梯"}.get(tier, f"第{tier}阶梯"),
            "month": row.get("month"), "query_month": row.get("fxny") or month,
            "consumption": number(row["sdl"]), "price": number(row["zhdj"]), "bill": number(row["zdf"]),
        })
    if not tiers:
        raise ValueError("无阶梯明细")
    attrs = {
        "query_month": month, "tiers": tiers, "price_name": data.get("djmc"),
        "price_code": data.get("djdm"), "total_bill": number(data["hjdf"]),
    }
    for name, field in (("current_tier", "dqdw"), ("current_price", "dqdj"),
                        ("total_consumption", "zsdl"), ("tier_spread_bill", "jtcedf")):
        if data.get(field) not in (None, ""):
            attrs[name] = number(data[field])
    return attrs["total_bill"], attrs


class MeterAPI:
    def __init__(self, session, token=None, account=None):
        self.session = session
        self.token = token
        self.account = account

    async def request(self, path, *, params=None, body=None):
        headers = {"qdly": "MDEJ", "Content-Type": "application/json"}
        if self.token:
            headers["hlwyy-Token"] = self.token
        async with self.session.request(
            "POST" if body else "GET", BASE + path, headers=headers, params=params,
            json=body, timeout=30, allow_redirects=False,
        ) as response:
            if response.status in (401, 403):
                raise AuthExpired
            if response.status != 200:
                raise ValueError("蒙电请求失败")
            result = await response.json(encoding="utf-8")
        if result.get("code") == 2:
            raise AuthExpired
        if result.get("code", 0 if path == "zhfw/account/key" else None) != 0 or not result.get("data"):
            raise ValueError("蒙电返回数据异常")
        return result["data"]

    @staticmethod
    def login_payload(public, username, password):
        from Crypto.Cipher import PKCS1_v1_5
        from Crypto.PublicKey import RSA

        key = RSA.import_key(base64.b64decode(public))
        payload = json.dumps({
            "lxdh": username, "dlkl": username, "dlmm": password,
            "qdly": "APP", "version": "3.1.3",
        }).encode()
        return PKCS1_v1_5.new(key).encrypt(payload)

    async def login(self, username, password):
        public = await self.request("zhfw/account/key")
        encrypted = await asyncio.to_thread(self.login_payload, public, username, password)
        await asyncio.sleep(1)
        result = await self.request("zhfw/account/loginNew3", body={
            "payLoad": base64.b64encode(encrypted).decode(), "publicKey": public,
        })
        self.token = result["token"]
        if not self.token:
            raise AuthExpired

    async def users(self):
        rows = await self.request("ggfw/communal/getUser")
        users = {str(r["yhdabh"]): r.get("yhmc") for r in rows if r.get("yhdabh")}
        if not users:
            raise ValueError("无绑定电表")
        return users

    def encrypted_account(self, key):
        if not key or len(key) != 16:
            raise ValueError("余额查询配置无效")
        from Crypto.Cipher import AES
        from Crypto.Util.Padding import pad

        cipher = AES.new(key, AES.MODE_ECB)
        return cipher.encrypt(pad(self.account.encode(), AES.block_size))

    async def balance(self, key):
        encrypted = await asyncio.to_thread(self.encrypted_account, key)
        data = await self.request("jffw/znjf/queryDfInfoNew_new", params={
            "yhdabh": base64.b64encode(encrypted).decode(),
        })
        return number(data["syje"]), {"desc": "结算余额，实际余额以表计为准。"}

    async def daily_consumption(self):
        data = await self.request("ggfw/khrydl/getKfrydl", params={"yhdabh": self.account, "ts": 30})
        return daily_rows(data)

    async def tiered_bill(self):
        month = (datetime.now(TZ).replace(day=1) - timedelta(days=1)).strftime("%Y%m")
        data = await self.request("mdej/jtyd/queryDfFxmxbList", params={"yhdabh": self.account, "fxny": month})
        return tier_rows(data, month)

    async def history(self):
        now = datetime.now(TZ)
        attrs = {}
        for year in range(now.year - 1, now.year + int(now.month > 1)):
            if year == now.year:
                await asyncio.sleep(1)
            data = await self.request("jffw/dldf/zztList", params={"yhdabh": self.account, "fxny": year})
            months = range(now.month, 13) if year < now.year else range(1, now.month)
            for month in months:
                attrs[f"{year}{month:02}"] = {
                    "bill": data["df"][month - 1], "consumption": data["dl"][month - 1],
                }
        attrs["current"] = {"bill": data["bqdf"], "consumption": data["bqdl"]}
        return number(data["bqdf"]), attrs
