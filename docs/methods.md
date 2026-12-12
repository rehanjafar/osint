# Reading the evidence

The [USGS weekly M4.5+ feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson) anchors the event list. The [EMSC catalogue](https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=500&minmag=4.5) provides up to 500 comparison records. Their coverage and update times differ.

The Rust engine indexes reports by origin time. Both catalogues are filtered by the inclusive replay cutoff before matching. Candidates must be within 60 seconds and within the selected great-circle distance. Depth and magnitude remain visible for comparison. Neither is a matching criterion.

| Status | Interpretation |
| --- | --- |
| Unpaired | No record met both thresholds. The event might be outside the other feed's coverage. |
| Ambiguous | More than one association remains in either direction. |
| Shared origin likely | One pair remains. USGS network `us` and an EMSC author of NEIC, USGS or US suggest common attribution. |
| Candidate | A single pairing meets the thresholds. Independence remains unknown. |

The agency rule is a heuristic. Aftershock clusters can create coincidental matches. A record rolling off a feed is not proof of a retraction. The two captures in this edition show the observed difference between those times, without establishing exact publication times.

[Earth Observatory Natural Event Tracker](https://eonet.gsfc.nasa.gov/docs/v3) supplies hazard observations. The explorer uses retained point observations and displays the nearest eligible earthquake within 500 km and 72 hours. The inputs are limited to the published snapshot. [Natural Earth](https://www.naturalearthdata.com/) supplies land geometry.

The [sensitivity report](../examples/sensitivity.rs) repeats the comparison at 5, 20, 40, 80 and 150 km. Changes measure dependence on thresholds, not accuracy.
