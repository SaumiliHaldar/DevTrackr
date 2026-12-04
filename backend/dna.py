"""Coding DNA: turn (local date, hour, count) rows into a developer's rhythm. Pure, no DB."""
from datetime import date

# Hour ranges in the user's local time. Night wraps past midnight.
PERSONAS = [
    ("Night Owl", "10 PM – 5 AM", lambda h: h >= 22 or h < 5),
    ("Early Bird", "5 – 10 AM", lambda h: 5 <= h < 10),
    ("Day Coder", "10 AM – 6 PM", lambda h: 10 <= h < 18),
    ("Evening Hacker", "6 – 10 PM", lambda h: 18 <= h < 22),
]
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def coding_dna(rows: list[tuple[date, int, int]]) -> dict:
    hours = [0] * 24
    weekdays = [0] * 7
    per_day: dict[date, int] = {}
    for day, hour, n in rows:
        hours[hour] += n
        weekdays[day.weekday()] += n
        per_day[day] = per_day.get(day, 0) + n

    total = sum(hours)
    if not total:
        return {"total": 0, "hours": hours}

    name, window, in_window = max(PERSONAS, key=lambda p: sum(hours[h] for h in range(24) if p[2](h)))
    share = sum(hours[h] for h in range(24) if in_window(h)) / total
    peak_hour = max(range(24), key=hours.__getitem__)
    peak_day = max(range(7), key=weekdays.__getitem__)

    return {
        "total": total,
        "hours": hours,
        "persona": name,
        "window": window,
        "share": round(share * 100),
        "peak_day": WEEKDAYS[peak_day],
        "peak_hour": peak_hour,
        "per_active_day": round(total / len(per_day), 1),
        "weekend_share": round((weekdays[5] + weekdays[6]) / total * 100),
        "active_days": len(per_day),
    }
