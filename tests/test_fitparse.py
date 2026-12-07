"""Known input -> expected output for the .fit reader, and broken inputs that must be refused."""

import pytest
from fit_tool.profile.profile_type import FileType, Sport

from app.fitparse import (FitError, decimate, haversine_km, parse_fit, semicircles_to_deg,
                          simplify, track_length_km)
from tests.fitgen import line_north, make_fit, utc


# ---- pure helpers, answers computable by hand ----

def test_semicircles():
    assert semicircles_to_deg(2**31) == 180.0
    assert semicircles_to_deg(2**30) == 90.0
    assert semicircles_to_deg(-(2**29)) == -45.0


def test_haversine_one_degree_is_111_km():
    # 2*pi*R/360 with R = 6371.0088 km
    assert haversine_km((0, 0), (1, 0)) == pytest.approx(111.195, abs=0.001)
    assert haversine_km((0, 0), (0, 1)) == pytest.approx(111.195, abs=0.001)
    assert haversine_km((45.46, 9.19), (45.46, 9.19)) == 0


def test_track_length_sums_segments():
    pts = line_north(0, 0, 11, 0.1)               # ten steps of 0.1 degree = 1 degree
    assert track_length_km(pts) == pytest.approx(111.195, abs=0.01)


def test_simplify_collinear_line_keeps_only_ends():
    pts = line_north(45.4, 9.1, 100)
    out = simplify(pts, 10)
    assert out == [pts[0], pts[-1]]


def test_simplify_respects_limit_and_keeps_ends():
    zigzag = [(45.4 + i * 0.001, 9.1 + (0.002 if i % 2 else 0)) for i in range(500)]
    out = simplify(zigzag, 50)
    assert 2 <= len(out) <= 50
    assert out[0] == zigzag[0] and out[-1] == zigzag[-1]


def test_simplify_short_input_untouched_and_bad_limit():
    pts = [(1.0, 1.0), (2.0, 2.0)]
    assert simplify(pts, 60) == pts
    with pytest.raises(ValueError):
        simplify(pts, 1)


def test_decimate_even_spacing():
    assert decimate(list(range(10)), 4) == [0, 3, 6, 9]
    assert decimate([1, 2], 600) == [1, 2]


# ---- whole files ----

def test_run_in_winter_time():
    start = utc(2023, 11, 25, 6, 48, 40)            # 07:48:40 in Italy (CET, +01:00)
    data = make_fit(start, line_north(45.46, 9.19, 50), total_distance_m=5000, timer_s=1800, hr=147)
    p = parse_fit(data)
    s = p["summary"]
    assert s["id"] == "20231125T064840Z"
    assert s["start"] == "2023-11-25T07:48:40+01:00"
    assert s["sport"] == "running"
    assert s["distance_km"] == 5.0
    assert s["duration_s"] == 1800
    assert s["avg_hr"] == 147
    assert s["has_track"] is True
    assert p["track"][0] == pytest.approx([45.46, 9.19], abs=1e-6)
    assert p["track"][-1] == pytest.approx([45.46 + 49 * 0.001, 9.19], abs=1e-6)
    assert len(p["series"]["t"]) == 50 and p["series"]["t"][:2] == [0, 10]


def test_summer_time_offset():
    start = utc(2023, 7, 16, 5, 31, 0)              # 07:31 in Italy (CEST, +02:00)
    s = parse_fit(make_fit(start, line_north(45.46, 9.19, 5)))["summary"]
    assert s["start"] == "2023-07-16T07:31:00+02:00"


def test_walking_sport_label():
    s = parse_fit(make_fit(utc(2026, 12, 5, 8, 26), line_north(45.46, 9.19, 5), sport=Sport.WALKING))["summary"]
    assert s["sport"] == "walking"


def test_no_session_distance_from_records():
    # 20 records, distance field i*100 m -> last is 1900 m
    p = parse_fit(make_fit(utc(2024, 1, 1, 9), line_north(45.46, 9.19, 20), session=False))
    assert p["summary"]["distance_km"] == 1.9
    assert p["summary"]["duration_s"] == 190      # 19 steps of 10 s


def test_no_session_no_distance_falls_back_to_gps():
    pts = line_north(0, 0, 11, 0.01)                # 0.1 degree = 11.1195 km
    p = parse_fit(make_fit(utc(2024, 1, 1, 9), pts, session=False, record_distance=False))
    assert p["summary"]["distance_km"] == pytest.approx(11.12, abs=0.01)


def test_activity_without_gps():
    p = parse_fit(make_fit(utc(2024, 1, 1, 9), [], total_distance_m=3000, timer_s=900))
    assert p["summary"]["has_track"] is False and p["track"] == [] and p["summary"]["thumb"] == []
    assert p["summary"]["distance_km"] == 3.0


# ---- inputs that must be refused with the right message ----

def test_garbage_is_refused():
    with pytest.raises(FitError, match="illeggibile"):
        parse_fit(b"questo non e' un file fit" * 10)


def test_empty_is_refused():
    with pytest.raises(FitError):
        parse_fit(b"")


def test_monitoring_file_is_not_an_activity():
    data = make_fit(utc(2024, 1, 1, 9), line_north(45.46, 9.19, 5), file_type=FileType.MONITORING_B)
    with pytest.raises(FitError, match="non è un'attività"):
        parse_fit(data)


def test_truncated_file_keeps_what_it_read():
    data = make_fit(utc(2024, 1, 1, 9), line_north(45.46, 9.19, 200), total_distance_m=20000)
    p = parse_fit(data[: len(data) // 2])
    assert p["summary"]["truncated"] is True
    assert p["summary"]["has_track"] is True
