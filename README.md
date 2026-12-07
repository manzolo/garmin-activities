# Manzolo Fit (garmin-activities)

Browse the activities recorded by a Garmin watch (`.fit` files) like a photo roll, in a small local web
page. The interface is in Italian.

- **Attività**: a grid grouped by month with a thumbnail of each track and a year/month scrubber.
  Open one to see the route on an OpenStreetMap map, the stats (distance, time, pace, heart rate, ascent,
  calories), an elevation and heart-rate chart, and the month calendar, which jumps only between months
  that have activities.
- **Statistiche**: totals (km, hours, ascent, active days), one card per kind (running, walking, cycling),
  km per month or per year, a day-by-day heatmap and personal records; filters by year and kind.

| Key | Action |
|---|---|
| ← → | previous / next activity |
| ↑ ↓ | previous / next month with activities, in the calendar |
| Esc | back to the grid |

## Run

```sh
cp .env.example .env          # set MEDIA_DIR and GARMIN_SUBDIR
make up                       # docker compose up -d --build
xdg-open http://127.0.0.1:8097
```

The app reads every `.fit` under the data folder, loose or inside `.zip` archives (a Garmin Connect
export works as is). The first scan of a few hundred files takes about a minute; then everything is
cached in `data/cache/` and a file is read again only if its content changes. Rescan after adding
files with `docker compose restart` or `curl -X POST 127.0.0.1:8097/api/rescan`.

The data folder is meant to be on a removable disk: compose mounts its parent (`MEDIA_DIR`) read-only
with `rslave` propagation, so the disk can be plugged in later. **With the disk unplugged the page
shows what is already cached**; an empty scan never wipes the cache. The same activity found twice
(same start time) is counted once.

The port is bound to `127.0.0.1` on purpose: GPS tracks tell where you live. Map tiles are fetched
by the browser from OpenStreetMap.

## Tests

```sh
make venv
make test        # known inputs -> expected outputs, plus broken and truncated files
make mutations   # injects known defects (after an identical-copy control) and checks the tests catch them
```

Test `.fit` files are generated on the fly (`tests/fitgen.py`) with answers computable by hand: no real
data in the repository.

## Credits

[Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause) is vendored in `static/vendor/leaflet/`;
`.fit` decoding by [fitdecode](https://github.com/polyvertex/fitdecode). MIT licensed.
