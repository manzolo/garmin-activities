"""Read Garmin .fit activity files into plain summaries and tracks."""

from __future__ import annotations

import datetime as dt
import io
import math
from zoneinfo import ZoneInfo

import fitdecode

SEMICIRCLE_DEG = 180.0 / 2**31
EARTH_RADIUS_KM = 6371.0088


class FitError(ValueError):
    """The file cannot be turned into an activity (corrupt, empty, not an activity)."""


def semicircles_to_deg(value: int) -> float:
    return value * SEMICIRCLE_DEG


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


def track_length_km(points: list[tuple[float, float]]) -> float:
    return sum(haversine_km(p, q) for p, q in zip(points, points[1:]))


def _rdp(points: list[tuple[float, float]], epsilon: float) -> list[int]:
    """Ramer-Douglas-Peucker on an equirectangular projection; returns kept indexes."""
    if len(points) < 3:
        return list(range(len(points)))
    coslat = math.cos(math.radians(points[0][0]))
    xy = [(p[1] * coslat, p[0]) for p in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        (x1, y1), (x2, y2) = xy[start], xy[end]
        dx, dy = x2 - x1, y2 - y1
        norm = math.hypot(dx, dy)
        best, best_i = -1.0, -1
        for i in range(start + 1, end):
            x0, y0 = xy[i]
            if norm == 0:
                d = math.hypot(x0 - x1, y0 - y1)
            else:
                d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / norm
            if d > best:
                best, best_i = d, i
        if best_i >= 0 and best > epsilon:
            keep[best_i] = True
            stack.append((start, best_i))
            stack.append((best_i, end))
    return [i for i, k in enumerate(keep) if k]


def simplify(points: list[tuple[float, float]], max_points: int) -> list[tuple[float, float]]:
    """Fewest-change polyline with at most max_points points; first and last always kept."""
    if max_points < 2:
        raise ValueError("max_points must be at least 2")
    if len(points) <= max_points:
        return list(points)
    epsilon = 1e-6
    while True:
        idx = _rdp(points, epsilon)
        if len(idx) <= max_points:
            return [points[i] for i in idx]
        epsilon *= 2


def decimate(values: list, max_len: int) -> list:
    """Evenly spaced samples, first and last kept."""
    if len(values) <= max_len:
        return list(values)
    step = (len(values) - 1) / (max_len - 1)
    return [values[round(i * step)] for i in range(max_len)]


def _val(msg, *names):
    for name in names:
        if msg.has_field(name):
            v = msg.get_value(name)
            if v is not None:
                return v
    return None


def _aware(ts: dt.datetime) -> dt.datetime:
    return ts if ts.tzinfo else ts.replace(tzinfo=dt.timezone.utc)


def parse_fit(data: bytes, tz: str = "Europe/Rome") -> dict:
    """Return {"summary": {...}, "track": [[lat, lon]...], "series": {...}} or raise FitError."""
    session: dict = {}
    file_type = None
    records = []  # (timestamp, lat, lon, hr, alt, dist_m)
    truncated = False
    try:
        with fitdecode.FitReader(io.BytesIO(data), check_crc=fitdecode.CrcCheck.DISABLED) as reader:
            for frame in reader:
                if not isinstance(frame, fitdecode.FitDataMessage):
                    continue
                if frame.name == "file_id":
                    file_type = _val(frame, "type")
                elif frame.name == "session" and not session:
                    for key in ("start_time", "sport", "sub_sport", "total_distance", "total_timer_time",
                                "total_elapsed_time", "avg_heart_rate", "max_heart_rate", "total_ascent",
                                "total_calories"):
                        v = _val(frame, key)
                        if v is not None:
                            session[key] = v
                elif frame.name == "record":
                    lat, lon = _val(frame, "position_lat"), _val(frame, "position_long")
                    records.append((
                        _val(frame, "timestamp"),
                        semicircles_to_deg(lat) if lat is not None else None,
                        semicircles_to_deg(lon) if lon is not None else None,
                        _val(frame, "heart_rate"),
                        _val(frame, "enhanced_altitude", "altitude"),
                        _val(frame, "distance"),
                    ))
    except Exception as exc:  # fitdecode raises several types on broken files
        if not session and not records:
            raise FitError(f"file illeggibile: {exc}") from exc
        truncated = True

    if file_type not in (None, "activity", 4):
        raise FitError(f"non è un'attività (tipo {file_type})")
    if not session and not records:
        raise FitError("nessuna sessione e nessun punto registrato")

    points = [(r[1], r[2]) for r in records if r[1] is not None and r[2] is not None
              and -90 <= r[1] <= 90 and -180 <= r[2] <= 180]
    start = session.get("start_time") or next((r[0] for r in records if r[0]), None)
    if start is None:
        raise FitError("nessuna data di inizio")
    start = _aware(start)
    zone = ZoneInfo(tz)

    distance_km = session.get("total_distance")
    if distance_km is not None:
        distance_km /= 1000
    else:
        last = next((r[5] for r in reversed(records) if r[5] is not None), None)
        distance_km = last / 1000 if last is not None else track_length_km(points)

    duration_s = session.get("total_timer_time")
    if duration_s is None:
        stamps = [r[0] for r in records if r[0]]
        duration_s = (stamps[-1] - stamps[0]).total_seconds() if len(stamps) > 1 else 0

    hrs = [r[3] for r in records if r[3]]
    sport = session.get("sport")
    summary = {
        "id": start.astimezone(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
        "start": start.astimezone(zone).isoformat(),
        "sport": str(sport) if sport is not None else "generic",
        "sub_sport": str(session["sub_sport"]) if "sub_sport" in session else None,
        "distance_km": round(distance_km, 3),
        "duration_s": round(float(duration_s)),
        "elapsed_s": round(float(session.get("total_elapsed_time", duration_s))),
        "avg_hr": session.get("avg_heart_rate") or (round(sum(hrs) / len(hrs)) if hrs else None),
        "max_hr": session.get("max_heart_rate") or (max(hrs) if hrs else None),
        "ascent_m": session.get("total_ascent"),
        "calories": session.get("total_calories"),
        "has_track": len(points) >= 2,
        "truncated": truncated,
        "thumb": [[round(a, 5), round(b, 5)] for a, b in simplify(points, 60)] if len(points) >= 2 else [],
    }

    t0 = records[0][0] if records and records[0][0] else None
    series_rows = [
        (round((_aware(r[0]) - _aware(t0)).total_seconds()) if (t0 and r[0]) else None,
         r[3], round(r[4], 1) if r[4] is not None else None,
         round(r[5] / 1000, 3) if r[5] is not None else None)
        for r in records
    ]
    series_rows = decimate(series_rows, 600)
    return {
        "summary": summary,
        "track": [[round(a, 6), round(b, 6)] for a, b in simplify(points, 2000)] if len(points) >= 2 else [],
        "series": {
            "t": [r[0] for r in series_rows],
            "hr": [r[1] for r in series_rows],
            "alt": [r[2] for r in series_rows],
            "km": [r[3] for r in series_rows],
        },
    }
