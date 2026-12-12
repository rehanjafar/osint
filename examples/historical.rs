//! NOAA NCEI/WDS Global Significant Earthquake Database, doi:10.7289/V5TD9V7K.
//! Run `cargo run --example historical` or pass a directory of saved HazEL
//! pages numbered 1.json, 2.json, ... . Includes only geolocated significant
//! events since 1300. The catalogue is selective and reporting varies over time.
use chrono::{Months, NaiveDate};
use serde_json::{json, Value};
use std::{collections::HashSet, env, error::Error, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const DATA: &str = "https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/earthquakes?minYear=1300";
const EVENT: &str = "https://www.ngdc.noaa.gov/hazel/view/hazards/earthquake/event-more-info";

fn page(n: u64, saved: Option<&Path>) -> Result<Value> {
    let bytes = if let Some(dir) = saved {
        fs::read(dir.join(format!("{n}.json")))?
    } else {
        let response = Command::new("curl")
            .args([
                "-q",
                "-fsSL",
                "--proto",
                "=https",
                "--retry",
                "2",
                "--max-time",
                "60",
            ])
            .arg(format!("{DATA}&page={n}"))
            .output()?;
        if !response.status.success() {
            return Err(format!(
                "HazEL page {n}: {}",
                String::from_utf8_lossy(&response.stderr)
            )
            .into());
        }
        response.stdout
    };
    let data: Value = serde_json::from_slice(&bytes)?;
    if data["page"] != n || !data["items"].is_array() {
        return Err(format!("Unexpected HazEL page {n}").into());
    }
    Ok(data)
}

// Retain only a contiguous prefix of the date. A missing minute means day
// precision even when an hour or stray seconds field was reported.
fn span(r: &Value) -> Option<(i64, i64, &'static str)> {
    let year = i32::try_from(r["year"].as_i64()?).ok()?;
    if year < 1300 {
        return None;
    }
    let part = |key: &str| u32::try_from(r[key].as_u64()?).ok();
    let date = NaiveDate::from_ymd_opt(year, 1, 1)?;
    let midnight = |d: NaiveDate| d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp_millis();
    let Some(month) = part("month") else {
        return Some((
            midnight(date),
            midnight(date.checked_add_months(Months::new(12))?),
            "year",
        ));
    };
    let date = NaiveDate::from_ymd_opt(year, month, 1)?;
    let Some(day) = part("day") else {
        return Some((
            midnight(date),
            midnight(date.checked_add_months(Months::new(1))?),
            "month",
        ));
    };
    let date = NaiveDate::from_ymd_opt(year, month, day)?;
    let (Some(h), Some(m)) = (part("hour"), part("minute")) else {
        return Some((midnight(date), midnight(date.succ_opt()?), "day"));
    };
    let start = date.and_hms_opt(h, m, 0)?.and_utc().timestamp_millis();
    let Some(s) = r["second"].as_f64() else {
        return Some((start, start + 60_000, "minute"));
    };
    if !(0.0..60.0).contains(&s) {
        return None;
    }
    let t = start + (s * 1000.0).round() as i64;
    Some((t, t.div_euclid(1000) * 1000 + 1000, "second"))
}

fn normalize(r: &Value) -> Option<Value> {
    let id = r["id"].as_u64()?;
    let lat = r["latitude"].as_f64().filter(|x| x.abs() <= 90.0)?;
    let lon = r["longitude"].as_f64().filter(|x| x.abs() <= 180.0)?;
    let (time, end, precision) = span(r)?;
    let mut event = json!({
        "id": format!("ncei-{id}"), "time": time, "end": end, "precision": precision,
        "lat": lat, "lon": lon, "mag": r["eqMagnitude"], "depth": r["eqDepth"],
        "place": r["locationName"].as_str()?, "source": "NOAA NCEI",
        "url": format!("{EVENT}/{id}")
    });
    // Prefer reported totals including associated hazards, then direct impacts.
    // Damage is in USD millions. Severity categories are not numerical estimates.
    for (key, field) in [("deaths", "deaths"), ("damage", "damageMillionsDollars")] {
        let total = &r[format!("{field}Total")];
        let value = if total.is_number() { total } else { &r[field] };
        if value.is_number() {
            event[key] = value.clone();
        }
    }
    if r["intensity"].is_number() {
        event["intensity"] = r["intensity"].clone();
    }
    if r["tsunamiEventId"].is_number() {
        event["tsunami"] = json!(true);
    }
    // Do not guess a scale when more than one has the same preferred magnitude.
    if let Some(mag) = r["eqMagnitude"].as_f64() {
        let mut scales = ["Mw", "Ms", "Mb", "Ml", "Mfa", "Unk"]
            .into_iter()
            .filter(|k| r[format!("eqMag{k}")].as_f64() == Some(mag));
        if let (Some(scale), None) = (scales.next(), scales.next()) {
            if scale != "Unk" {
                event["magType"] = json!(scale);
            }
        }
    }
    Some(event)
}

fn main() -> Result<()> {
    let saved = env::args_os().nth(1);
    let read = |n| page(n, saved.as_deref().map(Path::new));
    let mut data = read(1)?;
    let count = data["totalItems"].as_u64().ok_or("Missing totalItems")?;
    let pages = data["totalPages"].as_u64().ok_or("Missing totalPages")?;
    let mut ids = HashSet::new();
    let mut events = Vec::new();
    for n in 1..=pages {
        if n > 1 {
            data = read(n)?;
        }
        if data["totalItems"] != count || data["totalPages"] != pages {
            return Err("HazEL catalogue changed during download, please retry".into());
        }
        for r in data["items"].as_array().unwrap() {
            if !ids.insert(r["id"].as_u64().ok_or("Missing event ID")?) {
                return Err("Duplicate HazEL ID across pages".into());
            }
            if let Some(event) = normalize(r) {
                events.push(event);
            }
        }
    }
    if ids.len() as u64 != count || events.is_empty() {
        return Err("Incomplete HazEL catalogue".into());
    }
    events.sort_by_key(|r| r["time"].as_i64());
    let tmp = format!("historical.{}.tmp", std::process::id());
    fs::write(&tmp, serde_json::to_vec(&events)?)?;
    fs::rename(tmp, "historical.json")?;
    println!("Mapped {} of {count} significant earthquakes. Omitted {} records without usable dates or locations.", events.len(), ids.len()-events.len());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn uncertain_dates_end_at_next_calendar_boundary() {
        let (t, end, kind) = span(&json!({"year":1300,"second":0})).unwrap();
        assert_eq!(kind, "year");
        assert_eq!(end - t, 365 * 86_400_000);
        let (t, end, kind) = span(&json!({"year":1600,"month":2})).unwrap();
        assert_eq!(kind, "month");
        assert_eq!(end - t, 29 * 86_400_000);
        assert!(span(&json!({"year":1900,"month":2,"day":29})).is_none());
    }

    #[test]
    fn hourly_records_are_conservative_and_fractional_seconds_survive() {
        let mut r = json!({"year":1969,"month":12,"day":31,"hour":23});
        assert_eq!(span(&r), Some((-86_400_000, 0, "day")));
        r["minute"] = json!(59);
        assert_eq!(span(&r), Some((-60_000, 0, "minute")));
        r["second"] = json!(59.75);
        assert_eq!(span(&r), Some((-250, 0, "second")));
    }

    #[test]
    fn missing_values_are_not_estimated() {
        let mut r =
            json!({"id":1,"year":1350,"latitude":0,"locationName":"Example","damageAmountOrder":3});
        assert!(normalize(&r).is_none());
        r["longitude"] = json!(0);
        let e = normalize(&r).unwrap();
        assert!(e["mag"].is_null() && e["depth"].is_null() && e["damage"].is_null());
        r["eqMagnitude"] = json!(7);
        r["eqMagMw"] = json!(7);
        r["deaths"] = json!(10);
        r["deathsTotal"] = json!(15);
        let e = normalize(&r).unwrap();
        assert_eq!(e["magType"], "Mw");
        assert_eq!(e["deaths"], 15);
        r["eqMagMs"] = json!(7);
        assert!(normalize(&r).unwrap()["magType"].is_null());
    }
}
