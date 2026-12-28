"""Household energy insights. No cloud access."""
from datetime import date, timedelta
from math import isfinite


def number(raw):
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return value if isfinite(value) and value >= 0 else None


def wash(previous, counters, now):
    """Use the hardware counter, never guess individual cycles after an outage."""
    values = [number(value) for value in counters]
    if None in values or not values[0].is_integer():
        return previous
    before = previous.get("base")
    rows = previous.get("rows", [])
    if before and all(a >= b for a, b in zip(values, before)):
        count, water, power = [a - b for a, b in zip(values, before)]
        if not count or (not water and not power):
            return previous
        rows = [dict(at=now.isoformat(timespec="minutes"), count=int(count),
                     water=round(water, 2), power=round(power, 3)), *rows][:500]
    return {"base": values, "rows": rows}


def anomaly(days, key, limit):
    day = date.fromisoformat(key)
    samples = [number(days.get((day - timedelta(days=i)).isoformat())) for i in range(1, 15)]
    if None in samples:
        return None
    average = sum(samples) / 14
    usage = float(days[key])
    if usage > average * (1 + limit / 100) and usage - average >= 1:
        return f"用电 {usage:g} 度，前14天日均 {average:.2f} 度"
    return None


def evaluate(record, days, balance, today):
    """Keep actual warnings, not a recalculation with today's preferences."""
    limit = record.get("limit", 100)
    minimum = record.get("minimum", 50)
    last = record.get("last")
    alerts = []
    notify = []
    for key in sorted(days)[-60:]:
        if last and key <= last:
            continue
        text = anomaly(days, key, limit)
        if text:
            alerts.append({"date": key, "text": text})
            if last and key == (today - timedelta(days=1)).isoformat():
                notify.append(f"{key} {text}")
    if days:
        record["last"] = max(days)
    if balance is not None:
        low = balance < minimum
        if low and not record.get("low"):
            text = f"余额 ¥{balance:g}，低于 ¥{minimum}"
            alerts.append({"date": today.isoformat(), "text": text})
            if "low" in record:
                notify.append(text)
        record["low"] = low
    record["alerts"] = (alerts[::-1] + record.get("alerts", []))[:100]
    return notify if record.get("enabled") else []
