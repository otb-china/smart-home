"""中燃在线只读客户端，改编自 yahooor/zr-gas（MIT，见 LICENSE）。"""
from __future__ import annotations

import hashlib
import math
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, NamedTuple

CST = timezone(timedelta(hours=8))
BASE_URL = "https://zrds.95007.com"
ENDPOINT_CAPTCHA_IMG = "/controller/merchant/authCode.do"
ENDPOINT_SEND_SMS = "/user/sendsms3.do"
ENDPOINT_LOGIN_SMS = "/user/xcxMobileUserLogin"
ENDPOINT_GET_CUSTOMERS = "/crm_controller/user/getBindGasCustList"
ENDPOINT_GET_CUSTOMER_INFO = "/crm_controller/user/findCustInfoByCustCodeAndCustName"
ENDPOINT_GET_BILLS = "/crm_controller/payfee/getCustomerMoneyList"
ENDPOINT_METER_SNAPSHOT = "/zrmgr_iot/meterInfo/queryLatestMeterInfo.do"
SIGN_SALT = "yph1234567890"
X_MAS_SID_PREFIX = "aaahg10001/"


class AuthExpired(Exception):
    """需要重新登录或核对绑定。"""


class InvalidResponse(Exception):
    """查询失败，不将缺失值当作零。"""


def _first_number(*values) -> float | None:
    """Return the first valid number, keeping zero distinct from a missing value."""
    for value in values:
        if not isinstance(value, (int, float, str)) or isinstance(value, bool):
            continue
        try:
            number = float(value)
        except (ValueError, OverflowError):
            continue
        if math.isfinite(number):
            return number
    return None


class GasClient:
    def __init__(self, session, credentials=None):
        self.session = session
        self.credentials = credentials or {}

    def _generate_signature(self, param: str, timestamp: str) -> str:
        """Generate an MD5 signature: md5(param + salt + timestamp)."""
        raw = f"{param}{SIGN_SALT}{timestamp}"
        return hashlib.md5(raw.encode("utf-8")).hexdigest()

    @staticmethod
    def _get_timestamp() -> str:
        """Return current timestamp in milliseconds as a string."""
        return str(int(time.time() * 1000))

    async def captcha(self, mobile):
        params = {"flag": mobile, "tn": self._get_timestamp()}
        async with self.session.get(BASE_URL + ENDPOINT_CAPTCHA_IMG, params=params,
                                    allow_redirects=False, timeout=15) as response:
            if response.status != 200:
                raise InvalidResponse
            image = await response.read()
            if len(image) > 128 * 1024 or not image.startswith(b"\x89PNG\r\n\x1a\n"):
                raise InvalidResponse
            return image

    async def post(self, path, data, *, login=False, signed_for=None):
        # 将网络和响应解析错误隔离在请求边界，避免异常携带账号或响应内容。
        try:
            return await self._post(path, data, login=login, signed_for=signed_for)
        except (AuthExpired, InvalidResponse):
            raise
        except Exception:
            raise InvalidResponse from None

    async def _post(self, path, data, *, login, signed_for):
        headers = {}
        if not login:
            headers = {"platform": "mp-weixin", **self.credentials}
        if signed_for is not None:
            stamp = self._get_timestamp()
            data = dict(data, timeStamp=stamp, signature=self._generate_signature(signed_for, stamp))
        async with self.session.post(BASE_URL + path, data=data, headers=headers,
                                     timeout=20, allow_redirects=False) as response:
            if response.status in (401, 403):
                raise AuthExpired
            if response.status != 200:
                raise InvalidResponse
            result = await response.json()
        if not isinstance(result, dict):
            raise InvalidResponse
        status = str(result.get("status"))
        message = str(result.get("message") or result.get("msg") or "")
        if status == "255" or (not login and any(x in message for x in ("请先登录", "登录失效", "重新登录", "认证失败"))):
            raise AuthExpired
        if login:
            if status in ("-1", "2") or (status not in ("0", "1") and "成功" not in message):
                raise InvalidResponse
        elif status != "1" and str(result.get("code")) != "200" and result.get("success") is not True:
            raise InvalidResponse
        return result

    async def send_sms(self, mobile, code):
        await self.post(ENDPOINT_SEND_SMS, {"mobile": mobile, "codeKey": mobile,
                                            "codeKeyValue": code}, login=True)

    async def login(self, mobile, code):
        result = await self.post(ENDPOINT_LOGIN_SMS, {
            "mobile": mobile, "code": code, "channelType": "6", "openId": "", "unionId": "",
        }, login=True)
        data = result.get("data") or {}
        token = data.get("masToken") or result.get("masToken")
        uid = (data.get("data") or data).get("id")
        if not token or not uid:
            raise AuthExpired
        self.credentials = {"accessToken": token, "userId": str(uid)}
        sid = data.get("sid") or result.get("sid")
        if sid:
            self.credentials["x-mas-app-info"] = X_MAS_SID_PREFIX + str(sid)

    async def accounts(self):
        uid = self.credentials["userId"]
        result = await self.post(ENDPOINT_GET_CUSTOMERS, {"userId": uid, "state": "1"}, signed_for=uid)
        rows = result.get("data") or []
        if isinstance(rows, dict):
            rows = [rows]
        if not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
            raise InvalidResponse
        return {str(row["custCode"]): row.get("custName") or "" for row in rows if row.get("custCode")}

    async def detail(self, account, name):
        result = await self.post(ENDPOINT_GET_CUSTOMER_INFO, {"custCode": account, "custName": name},
                                 signed_for=account)
        info = result.get("data")
        if not isinstance(info, dict) or not info or str(info.get("custCode", account)) != account:
            raise InvalidResponse
        return info

    async def bills(self, account, now):
        # 分自然年查询近 12 个账单月，避免一次跨年被拒。
        start = now.year * 12 + (now.month - 1) - 11
        months = {}
        for year in range(start // 12, now.year + 1):
            first = max(1, start - year * 12 + 1)
            last = now.month if year == now.year else 12
            begin, end = f"{year}{first:02}", f"{year}{last:02}"
            result = await self.post(ENDPOINT_GET_BILLS, {
                "custCode": account, "startTime": begin, "endTime": end,
            }, signed_for=account)
            rows = result.get("data")
            if rows is None:
                raise InvalidResponse
            if isinstance(rows, dict):
                rows = rows.get("payGasCheckList", [rows])
            for bill in _parse_bill_items(rows):
                if begin <= bill.period <= end:
                    point = months.setdefault(bill.period, {"usage": 0.0, "amount": 0.0})
                    point["usage"] += bill.usage_volume
                    point["amount"] += bill.usage_amount
        return {m: {k: round(v, 4) for k, v in p.items()} for m, p in sorted(months.items())}

    async def snapshot(self, info):
        meter = str(info.get("metertype") or info.get("meterType") or "")
        kind = str(info.get("cardType") or info.get("cardTypeCode") or "")
        sub = str(info.get("subCardType") or "")
        card = str(info.get("cardNo") or "").strip()
        supported = (kind == "2800" and sub in {"12", "22", "32"}) or (kind == "4" and sub == "3")
        if meter != "02" or not supported or card.lower() in {"undefined", "null", "none"}:
            return {}
        if not re.fullmatch(r"[A-Za-z0-9]{4,40}", card):
            return {}
        result = await self.post(ENDPOINT_METER_SNAPSHOT, {"icCardCode": card})
        row = result.get("data") or {}
        if not isinstance(row, dict):
            return {}
        if row.get("unit") not in (None, "", "m³", "m3", "方", "立方米"):
            return {}
        volume = _first_number(row.get("effeGas"))
        stamp = str(row.get("dataTime") or "").strip()
        if volume is None or not re.match(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}", stamp):
            return {}
        date = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        return {"remaining": volume, "reported_at": (date if date.tzinfo else date.replace(tzinfo=CST)).isoformat()}

    async def read(self, account):
        accounts = await self.accounts()
        if account not in accounts:
            raise AuthExpired
        info = await self.detail(account, accounts[account])
        values = {
            "balance": _first_number(info.get("countMoney"), info.get("newCountMoney"), info.get("balance")),
            "arrears": _first_number(info.get("oweMoney")),
            "reading": _first_number(info.get("lastRecord")),
            "read_at": info.get("lastRecordTime"),
        }
        try:
            months = await self.bills(account, datetime.now(CST))
            if months:
                latest = max(months)
                values.update(month=latest, history=months, **months[latest])
        except AuthExpired:
            raise
        except (InvalidResponse, ValueError, TimeoutError, OSError):
            pass
        try:
            values.update(await self.snapshot(info))
        except AuthExpired:
            raise
        except (InvalidResponse, ValueError, TimeoutError, OSError):
            pass
        return values


class ZrGasBill(NamedTuple):
    period: str
    usage_volume: float
    usage_amount: float
    unit_price: float | None


def _usage_amount(item: dict[str, Any]) -> float:
    """账单金额：应收优先；预付费账户 receivable 恒为 "0.00"（真值字符串，
    不能用 or 链短路），按数值判断后回退实收 received/gasFee。"""
    receivable = _first_number(item.get("receivable"))
    if receivable is not None and receivable != 0:
        return receivable
    fallback = _first_number(
        item.get("received"), item.get("gasFee"), item.get("usageAmount"), item.get("payFee")
    )
    if fallback is not None:
        return fallback
    if receivable is not None:
        return receivable
    raise InvalidResponse("Bill history contains a missing or invalid amount")


def _parse_bill_items(items: Any) -> list[ZrGasBill]:
    """Parse a bill list payload shared by both sources.

    Field fallbacks cover both programs' captures:
    period: recordMonth / period / billingCycle
    volume: curQty / usageVolume / gasVolume
    amount: receivable / usageAmount / payFee
    price:   price / unitPrice
    """
    if not items:
        return []
    if isinstance(items, dict):
        items = [items]
    if not isinstance(items, list):
        raise InvalidResponse("Unexpected bill history shape")

    bills: list[ZrGasBill] = []
    for item in items:
        if not isinstance(item, dict):
            raise InvalidResponse("Unexpected bill row shape")
        period = item.get("recordMonth") or item.get("period") or item.get("billingCycle") or ""
        if not isinstance(period, str):
            raise InvalidResponse("Bill history contains an invalid period")
        # Match the entire supported value before normalization; never truncate bad suffixes.
        if not re.fullmatch(r"[0-9]{4}(?:0[1-9]|1[0-2])|[0-9]{4}[-/](?:0[1-9]|1[0-2])", period):
            raise InvalidResponse("Bill history contains an invalid period")
        period = period.replace("-", "").replace("/", "")
        volume = _first_number(item.get("curQty"), item.get("usageVolume"), item.get("gasVolume"))
        if volume is None:
            # Reject the entire response, not just this row: partial totals are misleading.
            raise InvalidResponse("Bill history contains a missing or invalid volume")

        bills.append(
            ZrGasBill(
                period=period,
                usage_volume=volume,
                usage_amount=_usage_amount(item),
                unit_price=_first_number(item.get("price"), item.get("unitPrice")),
            )
        )
    return bills
