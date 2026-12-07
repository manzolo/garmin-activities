"""Build small synthetic .fit files whose answers are known in advance."""

from __future__ import annotations

import datetime as dt

from fit_tool.fit_file_builder import FitFileBuilder
from fit_tool.profile.messages.file_id_message import FileIdMessage
from fit_tool.profile.messages.record_message import RecordMessage
from fit_tool.profile.messages.session_message import SessionMessage
from fit_tool.profile.profile_type import FileType, Manufacturer, Sport


def make_fit(
    start: dt.datetime,
    points: list[tuple[float, float]],
    *,
    step_s: int = 10,
    sport: Sport = Sport.RUNNING,
    hr: int | None = 140,
    session: bool = True,
    total_distance_m: float | None = None,
    timer_s: float | None = None,
    record_distance: bool = True,
    file_type: FileType = FileType.ACTIVITY,
) -> bytes:
    builder = FitFileBuilder(auto_define=True, min_string_size=50)
    fid = FileIdMessage()
    fid.type = file_type
    fid.manufacturer = Manufacturer.GARMIN.value
    fid.time_created = int(start.timestamp() * 1000)
    builder.add(fid)
    for i, (lat, lon) in enumerate(points):
        r = RecordMessage()
        r.timestamp = int((start.timestamp() + i * step_s) * 1000)
        r.position_lat = lat
        r.position_long = lon
        if hr is not None:
            r.heart_rate = hr
        if record_distance:
            r.distance = i * 100.0
        r.altitude = 200.0 + i
        builder.add(r)
    if session:
        s = SessionMessage()
        s.timestamp = int((start.timestamp() + len(points) * step_s) * 1000)
        s.start_time = int(start.timestamp() * 1000)
        s.sport = sport
        if total_distance_m is not None:
            s.total_distance = total_distance_m
        s.total_timer_time = timer_s if timer_s is not None else len(points) * step_s
        s.total_elapsed_time = s.total_timer_time
        if hr is not None:
            s.avg_heart_rate = hr
        builder.add(s)
    return builder.build().to_bytes()


def utc(*args) -> dt.datetime:
    return dt.datetime(*args, tzinfo=dt.timezone.utc)


def line_north(lat0: float, lon0: float, n: int, step_deg: float = 0.001) -> list[tuple[float, float]]:
    return [(lat0 + i * step_deg, lon0) for i in range(n)]
