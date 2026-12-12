# Faultline

Explore how much apparent corroboration survives a source audit. Compare USGS weekly M4.5+ events with the latest 500 EMSC M4.5+ records and inspect each candidate pair.

Run from the repository with Python 3.

    python3 -m http.server 8080 --bind 127.0.0.1

Open http://127.0.0.1:8080 and select a report or map point. Change the distance threshold to stress-test the pairing. Run `python3 refresh.py` with curl installed and reload to replace the bundled snapshot. Run `node test.mjs` with Node 24 to check matching.

## Interpretation

Pairs require origin times within 60 seconds and great-circle separation within the selected radius. Multiple possibilities in either direction are ambiguous. A USGS us network event paired with an EMSC NEIC, USGS or US author is flagged for likely shared origin. Other candidates may also share upstream observations. Magnitude scales can differ. Feed coverage, updates and cutoffs differ. This is exploratory and unsuitable for emergency alerts.

Sources include [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson), [EMSC](https://www.seismicportal.eu/) and [Natural Earth](https://www.naturalearthdata.com/).

## Next experiments

- Archive successive snapshots to replay what was knowable at each instant.
- Remove one upstream agency at a time and measure which conclusions survive.
- Evaluate against manually adjudicated pairs, including aftershock clusters and near misses.
