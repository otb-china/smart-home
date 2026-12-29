"""呼和浩特网上营业厅。只使用短信登录、已绑定水表及账单查询。"""

import base64
from datetime import date, datetime
import json
import math
from zoneinfo import ZoneInfo

BASE = "https://wt.hhchsw.com/onlinebusiness/"
CHINA = ZoneInfo("Asia/Shanghai")


class AuthExpired(Exception):
    """需要重新登录网厅。"""


def number(value):
    if not isinstance(value, (int, float, str)) or isinstance(value, bool):
        return None
    try:
        result = float(value)
    except ValueError:
        return None
    return result if math.isfinite(result) else None


def day(value):
    try:
        return date.fromisoformat(str(value)[:10]).isoformat()
    except ValueError:
        return None


def summarize(row, bills):
    history = []
    for item in bills:
        if str(item.get("clientNo")) != str(row["clientNo"]):
            continue
        billed = day(item.get("billDate"))
        if billed:
            history.append({
                "date": billed, "start": day(item.get("prevCopyDate")),
                "end": day(item.get("currCopyDate")), "usage": number(item.get("waterUsed")),
                "amount": number(item.get("waterFee")), "reading": number(item.get("currTo")),
            })
    history.sort(key=lambda bill: bill["date"], reverse=True)
    latest = history[0] if history else {}
    return {
        "balance": number(row.get("ymoney")), "arrears": number(row.get("qmoney")),
        "reading": latest.get("reading"), "read_at": latest.get("end"),
        "period": latest.get("date"), "usage": latest.get("usage"),
        "amount": latest.get("amount"), "history": history,
    }


class WaterClient:
    def __init__(self, session, credentials=None):
        self.session = session
        self.credentials = credentials
        self.challenge = None

    async def request(self, path, *, method="POST", form=False, **fields):
        # 网厅的登录、用水清单使用 URL 参数，短信和余额使用表单。
        payload = dict(systemcode="GD", accountType="XJ", token=self.credentials,
                       waterCorpId="3", UNID="", areaId=0, appVersion="1.0.0",
                       apiType="WTPC", apiTypeName="PC网厅", source="PC", **fields)
        args = {"requestPara": json.dumps(payload, ensure_ascii=False, separators=(",", ":"))}
        headers = {"token": self.credentials} if self.credentials else {}
        async with self.session.request(
            method, BASE + path, headers=headers, timeout=20, allow_redirects=False,
            params=None if form else args, data=args if form else None,
        ) as response:
            if response.status in (401, 403):
                raise AuthExpired
            if response.status != 200:
                raise ValueError("网厅请求失败")
            result = await response.json(content_type=None)
        if str(result.get("status")) == "11":
            raise AuthExpired
        if str(result.get("status")) != "0" and not isinstance(result.get("list"), list):
            raise ValueError("网厅未返回有效结果")
        return result

    async def captcha(self):
        async with self.session.post(BASE + "api/sms/nt/captcha", timeout=15,
                                     allow_redirects=False) as response:
            result = await response.json(content_type=None)
        self.challenge = result["captcha_token"]
        image = base64.b64decode(result["img"].split(",")[-1], validate=True)
        if not image.startswith(b"\x89PNG\r\n\x1a\n") or len(image) > 300000:
            raise ValueError("验证码图片无效")
        return image

    async def send_sms(self, mobile, code):
        await self.request("api/sms/nt/sendAuthCode/v2", form=True, mobile=mobile,
                           type=2, captcha=code, captchaToken=self.challenge)

    async def login(self, mobile, code):
        result = await self.request("pc/nt/login", phone=mobile, code=code)
        self.credentials = result["data"]["token"]
        if not self.credentials:
            raise AuthExpired

    async def accounts(self):
        result = await self.request("meter/getMyMeterInfoList", method="GET", pageSize=200)
        owners = list(dict.fromkeys(str(m["hostUserNo"]) for m in result["list"]
                                    if m.get("hostUserNo")))
        if not owners:
            return {}
        fees = await self.request("nt/queryHostusernoFeeMoney", form=True,
                                  hostuserno=",".join(owners))
        return {str(row["clientNo"]): row for group in fees["data"]
                for row in group.get("list") or [] if row.get("clientNo")}

    async def read(self, account):
        row = (await self.accounts()).get(account)
        if not row:
            raise AuthExpired
        year = datetime.now(CHINA).year
        bills = []
        for y in (year, year - 1):
            try:
                result = await self.request("meter/queryFeeInfoList", clientNo=account,
                                            clientNos="", feeStartMon=f"{y}-01",
                                            feeEndMon=f"{y}-12", feeStatus="2")
                bills.extend(result["data"] or [])
            except AuthExpired:
                raise
            except Exception:
                # 不把上一年的账单冒充今年查询失败时的最新账期。
                break
        return summarize(row, bills)
