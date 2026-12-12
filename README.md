# Faultline

**How many earthquake reports represent distinct evidence?** Explore a real pair of USGS and EMSC catalogues, replay events by origin time, and see which proposed matches depend on the search radius.

## Run locally

Use current stable Rust (1.89 or newer for file locking) and Cargo. Run from the repository root.

```sh
cargo run --locked -- serve
```

Open [localhost:8080](http://127.0.0.1:8080). To use a different port, append it after `serve`. The server binds only to IPv4 loopback. Once compiled, the bundled snapshot and map work offline.

1. Pick an earthquake in the event log. Inspect each agency, origin time and separation.
2. Narrow the search radius to see which associations disappear. A nearby pair may still describe different earthquakes in an aftershock sequence.
3. Move the timeline back. The cutoff applies to both catalogues before resolving competing matches. This reconstructs **event order**, not what agencies knew at that moment.
4. Compare the latest two captures in [Revisions](http://127.0.0.1:8080/revisions.html) after refreshing.

## Update and audit

```sh
cargo run --locked -- refresh
cargo run --locked -- revisions
cargo run --locked --example sensitivity
```

Refresh requires curl and internet access. It fetches both feeds, validates the records and preserves captures under `archive/` before replacing `snapshot.json`. Reload the page afterward. The Python refresh command delegates to this same Rust implementation. Local archives are excluded from Git. The bundled snapshot is tracked, so refreshing it changes the working tree.

The revision command emits JSON. A missing previous capture produces a null baseline. A report leaving a rolling feed does not imply a retraction. The sensitivity example compares matches at several distances without fetching new data.

## Reading the evidence

| Result | Meaning |
| --- | --- |
| Unpaired | No EMSC report met both limits for this USGS record. |
| Ambiguous | Multiple pairings are possible in at least one direction. |
| Shared origin likely | A unique match pairs USGS network `us` with EMSC author NEIC, USGS or US. |
| Candidate | One possible counterpart remains. Upstream observations may still overlap. |

The Rust engine searches a time index within ±60 seconds, then applies a great-circle distance threshold. The default is 80 km. Depth and magnitude are descriptive only. The source heuristic cannot establish independence. These are catalogue comparisons, unsuitable for emergency alerts.

## Local API

- [GET /api/events?radius=80](http://127.0.0.1:8080/api/events?radius=80) returns USGS properties, coordinates, possible EMSC reports, separation and status. Optional `cutoff` is inclusive Unix milliseconds. Radius is 0–500 km.
- [GET /api/revisions](http://127.0.0.1:8080/api/revisions) reports additions, removals and field changes by provider ID.
- Static hosting can use the browser matcher with the bundled data. Refresh and revision history require Rust.

## Verify

Use Node 24 and Rust with rustfmt and Clippy. These checks use local data.

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked --all-targets
cargo build --locked
node test.mjs
node smoke.mjs
```

The smoke test starts an ephemeral loopback server and compares Rust and browser results across three radii and three time cutoffs.

## Data

[USGS weekly magnitude 4.5+ feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson) · [EMSC latest 500 magnitude 4.5+ reports](https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=500&minmag=4.5) · [Natural Earth land geometry](https://www.naturalearthdata.com/). The feeds cover different windows and may be cached or revised independently.
