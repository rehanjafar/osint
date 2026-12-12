//! Pair USGS and EMSC reports by origin time and surface distance.

use chrono::DateTime;
use serde_json::{json, Value};

const WINDOW_MS: i64 = 60_000;
const EARTH_DIAMETER_KM: f64 = 12_742.0;

struct Report<'a> {
    properties: &'a Value,
    coordinates: &'a Value,
    time: i64,
    lon: f64,
    lat: f64,
}

fn reports(feed: &Value, cutoff: i64) -> impl Iterator<Item = Report<'_>> {
    feed["features"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(move |feature| {
            let properties = &feature["properties"];
            let coordinates = &feature["geometry"]["coordinates"];
            // USGS uses epoch milliseconds. EMSC uses RFC 3339 with fractional seconds.
            let stamp = &properties["time"];
            let time = stamp.as_i64().or_else(|| {
                Some(
                    DateTime::parse_from_rfc3339(stamp.as_str()?)
                        .ok()?
                        .timestamp_millis(),
                )
            })?;
            if time > cutoff {
                return None;
            }
            Some(Report {
                properties,
                coordinates,
                time,
                lon: coordinates[0].as_f64().filter(|x| x.abs() <= 180.0)?,
                lat: coordinates[1].as_f64().filter(|y| y.abs() <= 90.0)?,
            })
        })
}

fn distance_km(a: &Report, b: &Report) -> f64 {
    // At a pole or on the date line, equivalent longitudes must agree
    // exactly even at a zero-kilometer threshold.
    if a.lat == b.lat && (a.lat.abs() == 90.0 || (a.lon.abs() == 180.0 && b.lon.abs() == 180.0)) {
        return 0.0;
    }
    let dy = (a.lat - b.lat).to_radians() / 2.0;
    let dx = (a.lon - b.lon).to_radians() / 2.0;
    let h =
        dy.sin().powi(2) + a.lat.to_radians().cos() * b.lat.to_radians().cos() * dx.sin().powi(2);
    EARTH_DIAMETER_KM * h.clamp(0.0, 1.0).sqrt().asin()
}

fn shared_origin(p: &Value, q: &Value) -> bool {
    // Other contributing networks in p.sources need not own the preferred origin.
    p["net"] == "us"
        && q["auth"].as_str().is_some_and(|author| {
            ["NEIC", "USGS", "US"]
                .iter()
                .any(|code| author.eq_ignore_ascii_case(code))
        })
}

/// Compare both feeds through `cutoff` (inclusive epoch milliseconds), using a
/// radius in kilometers. This replays event times, not publication history.
/// Records without a usable time or coordinate pair are skipped.
pub fn compare(data: &Value, radius: f64, cutoff: i64) -> Value {
    let eu: Vec<_> = reports(&data["eu"], cutoff).collect();
    // Index by time for the search, retaining feed order and distinct identities
    // even when two records have identical properties or missing identifiers.
    let mut by_time: Vec<_> = (0..eu.len()).collect();
    by_time.sort_unstable_by_key(|&i| eu[i].time);
    let mut uses = vec![0usize; eu.len()];
    let mut rows = Vec::new();

    for us in reports(&data["us"], cutoff) {
        let start = us.time.saturating_sub(WINDOW_MS);
        let end = us.time.saturating_add(WINDOW_MS);
        let lo = by_time.partition_point(|&i| eu[i].time < start);
        let hi = by_time.partition_point(|&i| eu[i].time <= end);
        let mut matches = Vec::new();
        for &i in &by_time[lo..hi] {
            let km = distance_km(&us, &eu[i]);
            if km <= radius {
                uses[i] += 1;
                matches.push((i, km));
            }
        }
        matches.sort_unstable_by_key(|&(i, _)| i);
        rows.push((us, matches));
    }

    // Only after considering every visible USGS report can we resolve ties
    // in the reverse direction (multiple USGS reports for one EMSC report).
    let mut result = Vec::with_capacity(rows.len());
    for (us, matches) in rows {
        let status = match matches.as_slice() {
            [] => "Unpaired",
            [(i, _)] if uses[*i] == 1 => {
                if shared_origin(us.properties, eu[*i].properties) {
                    "Shared origin likely"
                } else {
                    "Candidate"
                }
            }
            _ => "Ambiguous",
        };
        let options: Vec<_> = matches
            .into_iter()
            .map(|(i, km)| {
                let seconds = us.time.abs_diff(eu[i].time) as f64 / 1000.0;
                json!({"q": eu[i].properties, "km": km, "seconds": seconds})
            })
            .collect();
        result.push(json!({
            "p": us.properties, "xy": us.coordinates, "options": options, "status": status
        }));
    }
    Value::Array(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feature(time: Value, longitude: f64) -> Value {
        json!({
            "properties": {"time": time},
            "geometry": {"coordinates": [longitude, 0.0, 15.0]}
        })
    }

    fn feeds(us: Vec<Value>, eu: Vec<Value>) -> Value {
        json!({"us": {"features": us}, "eu": {"features": eu}})
    }

    #[test]
    fn time_limits_are_inclusive_in_both_directions_and_keep_feed_order() {
        let data = feeds(
            vec![feature(json!(60_000), 0.0)],
            vec![
                feature(json!("1970-01-01T01:02:00+01:00"), 0.0),
                feature(json!("1970-01-01T00:02:00.001Z"), 0.0),
                feature(json!("1969-12-31T23:59:59.999Z"), 0.0),
                feature(json!("1970-01-01T00:00:00Z"), 0.0),
            ],
        );
        let rows = compare(&data, 0.0, i64::MAX);
        assert_eq!(rows[0]["status"], "Ambiguous");
        let options = rows[0]["options"].as_array().unwrap();
        assert_eq!(options.len(), 2);
        for (option, index) in options.iter().zip([0, 3]) {
            assert_eq!(option["q"], data["eu"]["features"][index]["properties"]);
            assert_eq!(option["seconds"], 60.0);
        }
    }

    #[test]
    fn cutoff_applies_to_both_feeds_before_reverse_ambiguity() {
        let data = feeds(
            vec![feature(json!(1000), 0.0), feature(json!(2000), 0.0)],
            vec![feature(json!("1970-01-01T00:00:01.125999Z"), 0.0)],
        );
        assert_eq!(compare(&data, 80.0, 999), json!([]));
        assert_eq!(compare(&data, 80.0, 1000)[0]["status"], "Unpaired");
        let rows = compare(&data, 80.0, 1125);
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert_eq!(rows[0]["status"], "Candidate");
        assert_eq!(rows[0]["options"][0]["seconds"], 0.125);
        let rows = compare(&data, 80.0, 2000);
        assert_eq!(rows[0]["status"], "Ambiguous");
        assert_eq!(rows[1]["status"], "Ambiguous");
    }

    #[test]
    fn dateline_and_radius_boundary_ignore_depth_but_preserve_coordinates() {
        let us = feature(json!(0), 179.9);
        let mut eu = feature(json!("1970-01-01T00:00:00Z"), -179.9);
        eu["geometry"]["coordinates"][2] = json!(-90.0);
        let data = feeds(vec![us], vec![eu]);
        let rows = compare(&data, 80.0, 0);
        let km = rows[0]["options"][0]["km"].as_f64().unwrap();
        assert!((km - 22.239).abs() < 0.001);
        assert_eq!(rows[0]["xy"], json!([179.9, 0.0, 15.0]));
        assert_eq!(compare(&data, km, 0)[0]["status"], "Candidate");
        assert_eq!(compare(&data, km - 0.001, 0)[0]["status"], "Unpaired");
    }

    #[test]
    fn attribution_uses_preferred_network_and_exact_author_code() {
        for (net, author, expected) in [
            ("us", "neic", "Shared origin likely"),
            ("us", "USGS", "Shared origin likely"),
            ("us", "Us", "Shared origin likely"),
            ("us", "USGS-OTHER", "Candidate"),
            ("us", "EMSC", "Candidate"),
            ("ak", "NEIC", "Candidate"),
        ] {
            let mut us = feature(json!(0), 0.0);
            us["properties"]["net"] = json!(net);
            us["properties"]["sources"] = json!(",us,ak,");
            let mut eu = feature(json!("1970-01-01T00:00:00Z"), 0.0);
            eu["properties"]["auth"] = json!(author);
            let data = feeds(vec![us], vec![eu]);
            let rows = compare(&data, 80.0, 0);
            assert_eq!(rows[0]["status"], expected, "{net} / {author}");
            assert_eq!(rows[0]["p"], data["us"]["features"][0]["properties"]);
        }
    }

    #[test]
    fn invalid_records_cannot_introduce_false_matches() {
        let data = feeds(
            vec![Value::Null, feature(json!(0), 0.0)],
            vec![
                feature(json!("unknown"), 0.0),
                json!({"properties":{"time":0}}),
            ],
        );
        let rows = compare(&data, 80.0, i64::MAX);
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert_eq!(rows[0]["options"], json!([]));
        assert_eq!(rows[0]["status"], "Unpaired");
    }
}
