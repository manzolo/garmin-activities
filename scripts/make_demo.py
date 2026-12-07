"""Generate a fake archive of .fit activities for demos and screenshots (no real data).

usage: python scripts/make_demo.py [OUT_DIR=demo/data]
Loops around a public park in Milan, two years of running, walking and some cycling.
"""
import datetime as dt
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fit_tool.profile.profile_type import Sport  # noqa: E402

from tests.fitgen import make_fit  # noqa: E402

CENTER = (45.4730, 9.1760)       # Parco Sempione, Milan


def loop(km: float, rnd: random.Random, step_m: float = 25):
    """A wobbly closed loop of about `km` kilometres around CENTER."""
    r_m = km * 1000 / (2 * math.pi)
    n = max(20, int(km * 1000 / step_m))
    phase = rnd.uniform(0, 2 * math.pi)
    sx, sy = rnd.uniform(0.6, 1.4), rnd.uniform(0.6, 1.4)
    pts = []
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        wobble = 1 + 0.12 * math.sin(3 * a + phase) + 0.06 * math.sin(7 * a)
        dx, dy = r_m * sx * math.cos(a) * wobble, r_m * sy * math.sin(a) * wobble
        lat = CENTER[0] + dy / 111_195 + rnd.uniform(-3e-5, 3e-5)
        lon = CENTER[1] + dx / (111_195 * math.cos(math.radians(CENTER[0]))) + rnd.uniform(-3e-5, 3e-5)
        pts.append((lat, lon))
    return pts


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    rnd = random.Random(42)
    day = dt.datetime(2024, 9, 1, 7, 30, tzinfo=dt.timezone.utc)
    end = dt.datetime(2026, 11, 30, tzinfo=dt.timezone.utc)
    count = 0
    while day < end:
        day += dt.timedelta(days=rnd.choice([2, 3, 3, 4, 5, 7, 9]))
        kind = rnd.choices([Sport.RUNNING, Sport.WALKING, Sport.CYCLING], [5, 4, 1])[0]
        km = {Sport.RUNNING: rnd.uniform(4, 16), Sport.WALKING: rnd.uniform(3, 12), Sport.CYCLING: rnd.uniform(12, 35)}[kind]
        pace = {Sport.RUNNING: rnd.uniform(320, 400), Sport.WALKING: rnd.uniform(560, 720), Sport.CYCLING: rnd.uniform(130, 170)}[kind]
        pts = loop(km, rnd, step_m=25 if kind != Sport.CYCLING else 60)
        timer = km * pace
        start = day.replace(hour=rnd.choice([6, 7, 8, 16, 17]), minute=rnd.randrange(60))
        hr = {Sport.RUNNING: rnd.randint(138, 158), Sport.WALKING: rnd.randint(100, 122), Sport.CYCLING: rnd.randint(118, 140)}[kind]
        data = make_fit(start, pts, step_s=max(1, round(timer / len(pts))), sport=kind, hr=hr,
                        total_distance_m=km * 1000, timer_s=timer)
        (out / f"{start:%Y-%m-%d-%H-%M-%S}.fit").write_bytes(data)
        count += 1
    print(f"{count} attività finte in {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "demo/data"))
