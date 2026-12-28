"""Build cumulative readings from settled IMPC days in China Standard Time."""
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation

CST = timezone(timedelta(hours=8))


def readings(attributes, today):
    result = {}
    for key, value in attributes.items():
        try:
            day = date.fromisoformat(key)
            amount = Decimal(str(value))
        except (ValueError, InvalidOperation):
            continue
        if day.isoformat() == key and day < today and amount.is_finite() and 0 <= amount < 10**9:
            result[key] = str(amount)
    return result


def series(days):
    """One baseline and one end-of-day reading per known day, no interpolation."""
    total = Decimal(0)
    for index, key in enumerate(sorted(days)):
        end = datetime.combine(date.fromisoformat(key), time(23), CST)
        if not index:
            yield end - timedelta(days=1), 0.0
        total += Decimal(days[key])
        yield end, float(total)
