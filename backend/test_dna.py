"""Run: python test_dna.py"""
from datetime import date
from dna import coding_dna

sat, mon = date(2026, 11, 28), date(2026, 11, 30)  # Saturday, Monday

# Mostly late-night commits, including after midnight (wrap-around)
d = coding_dna([(mon, 23, 4), (mon, 1, 2), (sat, 14, 2)])
assert d["persona"] == "Night Owl", d
assert d["share"] == 75 and d["total"] == 8
assert d["peak_hour"] == 23 and d["peak_day"] == "Mon"
assert d["weekend_share"] == 25 and d["active_days"] == 2 and d["per_active_day"] == 4.0
assert len(d["hours"]) == 24 and d["hours"][1] == 2

assert coding_dna([(mon, 7, 3), (mon, 15, 1)])["persona"] == "Early Bird"
assert coding_dna([]) == {"total": 0, "hours": [0] * 24}
print("dna ok")
