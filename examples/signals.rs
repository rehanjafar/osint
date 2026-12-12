//! Compare NASA EONET point observations to the current USGS snapshot.
//! Fetch with `cargo run --example signals` or use a saved EONET v3 response
//! with `cargo run --example signals -- examples/eonet.json`.
use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};
use std::{env, error::Error, fs, process::Command};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const RADIUS_KM: f64 = 500.0;
const HOURS: i64 = 72;
const WINDOW_MS: i64 = HOURS * 3_600_000;

#[derive(Clone, Copy)]
struct Point {
    time: i64,
    lon: f64,
    lat: f64,
}

impl Point {
    fn read(geometry: &Value, time: i64) -> Option<Self> {
        if geometry["type"] != "Point" || DateTime::from_timestamp_millis(time).is_none() {
            return None;
        }
        let xy = &geometry["coordinates"];
        Some(Self {
            time,
            lon: xy[0].as_f64().filter(|x| x.abs() <= 180.0)?,
            lat: xy[1].as_f64().filter(|y| y.abs() <= 90.0)?,
        })
    }

    fn separation(self, other: Self) -> Option<(f64, u64)> {
        let dt = self.time.abs_diff(other.time);
        if dt > WINDOW_MS as u64 {
            return None;
        }
        let dy = (self.lat - other.lat).to_radians() / 2.0;
        let dx = (self.lon - other.lon).to_radians() / 2.0;
        let h = dy.sin().powi(2)
            + self.lat.to_radians().cos() * other.lat.to_radians().cos() * dx.sin().powi(2);
        let km = 12742.0 * h.clamp(0.0, 1.0).sqrt().asin();
        (km <= RADIUS_KM).then_some((km, dt))
    }
}

fn utc(time: i64) -> String {
    DateTime::from_timestamp_millis(time)
        .unwrap()
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn row(event: &Value, quakes: &[(Point, &Value)], start: i64, end: i64) -> Option<Value> {
    let points: Vec<_> = event["geometry"]
        .as_array()?
        .iter()
        .filter_map(|g| {
            let t = DateTime::parse_from_rfc3339(g["date"].as_str()?)
                .ok()?
                .timestamp_millis();
            if !(start..=end).contains(&t) {
                return None;
            }
            Point::read(g, t)
        })
        .collect();
    // Check the complete observed track, not just the latest position.
    let mut chosen = *points.iter().max_by_key(|p| p.time)?;
    let mut best = None;
    for p in points {
        for &(q, feature) in quakes {
            if let Some((km, dt)) = p.separation(q) {
                if best.is_none_or(|(d, t, _, _)| (km, dt) < (d, t)) {
                    chosen = p;
                    best = Some((km, dt, q, feature));
                }
            }
        }
    }
    let nearest = best.map(|(km, dt, q, f)| {
        let p = &f["properties"];
        json!({
            "id": f["id"], "url": p["url"], "place": p["place"], "mag": p["mag"],
            "time": utc(q.time), "xy": [q.lon, q.lat],
            "km": (km * 100.0).round() / 100.0,
            "hours": (dt as f64 / 3600.0).round() / 1000.0
        })
    });
    Some(json!({
        "id": event["id"].as_str()?, "title": event["title"].as_str()?,
        "category": event["categories"][0]["title"].as_str().unwrap_or("Other"),
        "url": event["link"], "time": utc(chosen.time), "xy": [chosen.lon, chosen.lat],
        "nearest": nearest
    }))
}

fn fetch(url: &str) -> Result<Value> {
    let output = Command::new("curl")
        .args(["-q", "-fsSL", "--proto", "=https", "--max-time", "60", url])
        .output()?;
    if !output.status.success() {
        return Err(format!(
            "EONET unavailable: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    let mut feed: Value = serde_json::from_slice(&output.stdout)?;
    if !feed.is_object() {
        return Err("Unexpected NASA response".into());
    }
    feed["retrieved"] = json!(Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true));
    Ok(feed)
}

fn generate() -> Result<()> {
    let snapshot: Value = serde_json::from_slice(&fs::read("snapshot.json")?)?;
    let quakes: Vec<_> = snapshot["us"]["features"]
        .as_array()
        .ok_or("Missing USGS feed")?
        .iter()
        .filter_map(|f| {
            let p = Point::read(&f["geometry"], f["properties"]["time"].as_i64()?)?;
            Some((p, f))
        })
        .collect();
    let times = quakes.iter().map(|(q, _)| q.time);
    let start = times.clone().min().ok_or("No valid USGS records")? - WINDOW_MS;
    let end = times.max().unwrap() + WINDOW_MS;
    let url = format!(
        "https://eonet.gsfc.nasa.gov/api/v3/events?status=all&start={}&end={}",
        &utc(start)[..10],
        &utc(end)[..10]
    );
    let feed = match env::args_os().nth(1) {
        Some(path) => serde_json::from_slice(&fs::read(path)?)?,
        None => fetch(&url)?,
    };
    if feed["source"].as_str().is_some_and(|source| source != url) {
        return Err(
            "Saved EONET extract covers different dates. Refresh without a file argument.".into(),
        );
    }
    let events: Vec<_> = feed["events"]
        .as_array()
        .ok_or("Missing EONET events")?
        .iter()
        .filter_map(|e| row(e, &quakes, start, end))
        .collect();
    let near = events.iter().filter(|e| !e["nearest"].is_null()).count();
    let result = json!({
        "source": url, "retrieved": feed["retrieved"], "captured": snapshot["captured"],
        "start": utc(start), "end": utc(end), "radiusKm": RADIUS_KM, "windowHours": HOURS,
        "quakes": quakes.len(), "events": events,
        "note": "Proximity alone gives no evidence of causation. EONET point dates may default to midnight UTC. Each event shows its closest qualifying observation or its latest point if none qualifies. Polygon observations are excluded."
    });
    let tmp = format!("signals.{}.tmp", std::process::id());
    fs::write(&tmp, serde_json::to_vec(&result)?)?;
    fs::rename(tmp, "signals.json")?;
    println!(
        "{near} of {} EONET events had a nearby earthquake among {} USGS reports. Wrote signals.json.",
        events.len(),
        quakes.len()
    );
    Ok(())
}

fn main() {
    if let Err(e) = generate() {
        eprintln!("Could not update signals.json. Existing data unchanged. {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boundaries_and_dateline() {
        let a = Point {
            time: 0,
            lon: 179.0,
            lat: 0.0,
        };
        let b = Point {
            time: WINDOW_MS,
            lon: -179.0,
            ..a
        };
        assert!((a.separation(b).unwrap().0 - 222.39).abs() < 0.01);
        assert!(a
            .separation(Point {
                time: WINDOW_MS + 1,
                ..b
            })
            .is_none());
        assert!(a.separation(Point { lon: 174.0, ..b }).is_none());
    }

    #[test]
    fn chooses_closest_track_point_then_time_and_ignores_polygons() {
        let event = json!({"id":"a", "title":"Storm", "geometry":[
            {"type":"Point", "coordinates":[1,0], "date":"1970-01-01T00:00:00Z"},
            {"type":"Point", "coordinates":[4,0], "date":"1970-01-02T00:00:00Z"},
            {"type":"Polygon", "coordinates":[[[0,0]]], "date":"1970-01-03T00:00:00Z"}
        ]});
        let q = Point {
            time: 0,
            lon: 0.0,
            lat: 0.0,
        };
        let quakes = [
            (
                Point {
                    time: WINDOW_MS,
                    ..q
                },
                &json!({"id":"late"}),
            ),
            (q, &json!({"id":"near"})),
        ];
        let r = row(&event, &quakes, 0, WINDOW_MS).unwrap();
        assert_eq!(r["nearest"]["id"], "near");
        assert_eq!(r["xy"][0], 1.0);
        let unpaired = row(&event, &[], 0, WINDOW_MS).unwrap();
        assert!(unpaired["nearest"].is_null());
        assert_eq!(unpaired["xy"][0], 4.0);
        assert!(row(&event, &quakes, WINDOW_MS, WINDOW_MS * 2).is_none());
    }
}
