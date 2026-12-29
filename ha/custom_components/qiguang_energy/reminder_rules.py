"""Decision rules for opt-in household notifications."""
import re
from math import isfinite

KINDS = ("done", "running", "battery", "supply", "offline", "energy")
DEFAULTS = {
    "enabled": False, "start": "22:00", "end": "07:00", "interval": 24,
    "running": 120, "offline": 60, "lithium": 20, "dry": 5, "supply": 15,
    "groups": {k: {"enabled": False, "targets": []} for k in KINDS},
}
DONE = {"结束", "程序结束", "洗衣程序运行完烘干结束", "洗衣程序运行完抖散结束"}
INVALID = {"unknown", "unavailable", "", None}


def allowed(config, kind, key):
    group = config["groups"][kind]
    return config["enabled"] and group["enabled"] and key in group["targets"]


def quiet(config, now):
    start, end = config["start"], config["end"]
    time = now.strftime("%H:%M")
    return start <= time < end if start <= end else time >= start or time < end


def completed(old, new):
    return (old not in INVALID and old not in DONE and new in DONE
            and not re.search("待机|预约|未启动|故障", old))


def classify(platform, entity, name, attributes):
    """Return only supported, read-only signals. Never infer power from a setting."""
    domain = entity.split(".")[0]
    if domain not in {"sensor", "binary_sensor", "switch", "light", "fan", "vacuum",
                      "media_player", "humidifier", "climate", "cover", "water_heater"}:
        return []
    kinds = ["offline"]
    if platform == "haier" and domain == "sensor":
        if entity.endswith("_cyclephase") and name.endswith(("洗涤阶段", "程序运行节点")):
            kinds.append("done")
        if entity.endswith("_heatingstatus") and "加热" in name:
            kinds.append("running")
    if domain == "vacuum":
        kinds.append("running")
    if domain not in {"sensor", "binary_sensor"}:
        return kinds
    unit = attributes.get("unit_of_measurement")
    battery = attributes.get("device_class") == "battery"
    if domain == "binary_sensor":
        # 安装、高温等开关同样含有“锂电池”，只有明确低电信号才可兜底。
        if not re.search("安装|高温|报警设置|阈值", name) and (
            battery or re.search("电量低|低电量|电池电量不足|低电池", name)
        ):
            kinds.append("battery")
    elif unit in ("%", "％") and not re.search("阈值|电压|报警设置", name) and (
        battery or re.search("电池电量|电池百分比|锂电池|干电池|猫眼电量", name)
    ):
        kinds.append("battery")
    # 与 VacuumPanel 和首页异常列表保持一致，仍保留离线监测。
    if platform == "ecovacs" and re.search(
        "hand.?filter|sewage.?box|手持过滤器|污水箱", entity + " " + name, re.I
    ):
        return kinds
    if (domain == "sensor" and unit in ("%", "％") and
            (entity.endswith("_lifespan") or re.search("滤芯|滤网|刷|耗材|拖布|尘袋", name)
             and re.search("剩余|寿命", name)) or
            domain == "binary_sensor" and re.search("(滤芯|滤网|耗材).*(更换|不足|到期|提醒)", name)):
        kinds.append("supply")
    return kinds


def is_lithium(name, device_name="", platform=""):
    if re.search("干电池|纽扣|碱性", name):
        return False
    if re.search("锂|猫眼|充电|lithium", name, re.I):
        return True
    if platform == "ecovacs" or re.search("扫地|吸尘|门铃|摄像|音箱|平板|手机|台灯|感应灯", device_name):
        return True
    return False


def condition(kind, items, config=None, device_name="", platform=""):
    """None means indeterminate, empty string means recovered."""
    if not items:
        return None
    if kind == "offline":
        if all(value == "unavailable" for _, value in items):
            return "设备持续不可用"
        return ""
    cfg = config or DEFAULTS
    lithium_limit = cfg.get("lithium", DEFAULTS["lithium"])
    dry_limit = cfg.get("dry", DEFAULTS["dry"])
    supply_limit = cfg.get("supply", DEFAULTS["supply"])
    valid = False
    warnings = []
    numeric_battery = False
    binary_warnings = []
    for name, value in items:
        if value in INVALID:
            continue
        if kind == "running":
            valid = True
            if value in ("加热", "cleaning", "启动"):
                return {"加热": "持续加热", "cleaning": "持续清扫", "启动": "持续运行"}[value]
        elif value in ("on", "off"):
            valid = True
            if value == "on":
                if kind == "battery":
                    binary_warnings.append(name)
                else:
                    warnings.append(name)
        else:
            try:
                n = float(value)
            except ValueError:
                continue
            if not isfinite(n) or not 0 <= n <= 100:
                continue
            valid = True
            if kind == "battery":
                numeric_battery = True
                limit = lithium_limit if is_lithium(name, device_name, platform) else dry_limit
            else:
                limit = supply_limit
            if n <= limit:
                warnings.append(f"{name} {n:g}%")
    if kind == "battery" and not numeric_battery:
        warnings.extend(binary_warnings)
    return "、".join(warnings) if valid else None


def due(config, kind, state, message, now):
    """Duration starts from observation, not a restored entity timestamp."""
    if not message:
        state.pop("since", None)
        if message == "":
            state.pop("sent", None)
        return False
    since = state.setdefault("since", now.timestamp())
    delay = config[kind] if kind in ("running", "offline") else 0
    if now.timestamp() - since < delay * 60 or quiet(config, now):
        return False
    last = state.get("sent")
    return last is None or now.timestamp() - last >= config["interval"] * 3600
