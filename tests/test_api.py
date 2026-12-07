"""The store and the HTTP API on a folder built for the test: loose files, a zip, a copy, broken files."""

import os
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.store import Store
from tests.fitgen import line_north, make_fit, utc

A = utc(2023, 11, 4, 7, 19, 9)
B = utc(2023, 11, 25, 6, 48, 40)
C = utc(2022, 3, 27, 7, 30, 59)


@pytest.fixture
def folder(tmp_path):
    data = tmp_path / "data"
    (data / "sub").mkdir(parents=True)
    (data / "a.fit").write_bytes(make_fit(A, line_north(45.46, 9.19, 30), total_distance_m=17050, timer_s=6420))
    (data / "b.fit").write_bytes(make_fit(B, line_north(45.46, 9.19, 30), total_distance_m=17010, timer_s=6748))
    (data / "sub" / "b-copy.fit").write_bytes((data / "b.fit").read_bytes())          # same activity twice
    with zipfile.ZipFile(data / "old.zip", "w") as zf:
        zf.writestr("Activities/c.fit", make_fit(C, line_north(45.46, 9.19, 30), total_distance_m=13790))
        zf.writestr("Activities/readme.txt", "not a fit")
    (data / "broken.fit").write_bytes(b"\x00garbage" * 20)
    (data / "broken.zip").write_bytes(b"PK not really")
    (data / "click.fit").write_bytes(make_fit(utc(2024, 7, 3, 3, 41), [], timer_s=0))  # button pressed by mistake
    return data, tmp_path / "cache"


def test_scan_counts(folder):
    data, cache = folder
    s = Store(data, cache)
    s.scan()
    ids = [a["id"] for a in s.listing()]
    assert ids == ["20220327T073059Z", "20231104T071909Z", "20231125T064840Z"]   # oldest first
    assert s.duplicates == 1
    assert set(s.errors) == {"broken.fit", "broken.zip"}


def test_detail_prev_next(folder):
    data, cache = folder
    s = Store(data, cache)
    s.scan()
    d = s.detail("20231104T071909Z")
    assert d["prev"] == "20220327T073059Z" and d["next"] == "20231125T064840Z"
    assert s.detail("20220327T073059Z")["prev"] is None
    assert s.detail("20231125T064840Z")["next"] is None
    assert len(d["track"]) >= 2
    assert s.detail("nope") is None


def test_cache_survives_missing_disk(folder):
    data, cache = folder
    Store(data, cache).scan()
    gone = Store(data.parent / "not-mounted", cache)
    assert len(gone.listing()) == 3              # served from the cache at once
    gone.scan()
    assert len(gone.listing()) == 3              # an empty scan must not wipe it


def test_changed_file_is_read_again(folder):
    data, cache = folder
    Store(data, cache).scan()
    new = utc(2023, 11, 12, 9, 3, 51)
    (data / "a.fit").write_bytes(make_fit(new, line_north(45.46, 9.19, 10), total_distance_m=13370))
    os.utime(data / "a.fit", (1_900_000_000, 1_900_000_000))
    s = Store(data, cache)
    s.scan()
    assert "20231112T090351Z" in s.activities and "20231104T071909Z" not in s.activities


def test_same_size_and_date_but_new_content(folder):
    # a corrected file keeps size and mtime (e.g. sport byte changed in place): it must be read again
    from fit_tool.profile.profile_type import Sport
    data, cache = folder
    Store(data, cache).scan()
    st = (data / "a.fit").stat()
    walk = make_fit(A, line_north(45.46, 9.19, 30), total_distance_m=17050, timer_s=6420, sport=Sport.WALKING)
    assert len(walk) == st.st_size
    (data / "a.fit").write_bytes(walk)
    os.utime(data / "a.fit", (st.st_atime, st.st_mtime))
    s = Store(data, cache)
    s.scan()
    assert s.activities["20231104T071909Z"]["sport"] == "walking"


def test_api(folder):
    data, cache = folder
    app = create_app(str(data), str(cache), scan_on_start=False)
    app.state.store.scan()
    c = TestClient(app)
    r = c.get("/api/activities").json()
    assert r["scanning"] is False and len(r["activities"]) == 3 and r["errors"] == 2 and r["duplicates"] == 1
    b = c.get("/api/activities/20231125T064840Z").json()
    assert b["distance_km"] == 17.01 and b["start"] == "2023-11-25T07:48:40+01:00" and b["prev"] == "20231104T071909Z"
    assert c.get("/api/activities/20990101T000000Z").status_code == 404
    page = c.get("/")
    assert page.status_code == 200 and "Statistiche" in page.text
    assert c.get("/static/app.js").status_code == 200
    assert c.get("/static/stats.js").status_code == 200
