//! Keep a write-once copy of each capture and compare provider records by ID.
use chrono::{DateTime, Utc};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::Path;
use std::process::Command;

const USGS: &str = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson";
const EMSC: &str =
    "https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=500&minmag=4.5";

fn fetch(url: &str) -> Result<Value, String> {
    let response = Command::new("curl")
        .args(["-q", "-fsSL", "--proto", "=https", "--max-time", "60", url])
        .output()
        .map_err(|e| format!("Could not run curl: {e}"))?;
    if !response.status.success() {
        return Err(format!(
            "{url}: {}",
            String::from_utf8_lossy(&response.stderr).trim()
        ));
    }
    serde_json::from_slice(&response.stdout).map_err(|e| format!("{url}: {e}"))
}

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(ErrorKind::InvalidData, message.into())
}

fn capture_name(snapshot: &Value) -> io::Result<String> {
    let time = snapshot["captured"]
        .as_str()
        .ok_or_else(|| invalid("Missing capture time"))?;
    let utc = DateTime::parse_from_rfc3339(time)
        .map_err(|e| invalid(e.to_string()))?
        .with_timezone(&Utc);
    // Fixed precision and UTC make names sort in chronological order.
    Ok(utc.format("%Y%m%dT%H%M%S%9fZ.json").to_string())
}

type Events<'a> = BTreeMap<&'a str, &'a Value>;

fn events<'a>(snapshot: &'a Value, source: &str) -> io::Result<Events<'a>> {
    let features = snapshot[source]["features"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or_else(|| invalid(format!("Missing or empty {source} feed")))?;
    let mut rows = Events::new();
    for f in features {
        let id = f["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| invalid(format!("Missing {source} event ID")))?;
        let p = &f["properties"];
        let coords = &f["geometry"]["coordinates"];
        let valid_time = match source {
            "us" => p["time"].is_i64(),
            _ => p["time"]
                .as_str()
                .is_some_and(|t| DateTime::parse_from_rfc3339(t).is_ok()),
        };
        if !valid_time
            || !p["mag"].is_number()
            || !coords[0].as_f64().is_some_and(|v| v.abs() <= 180.0)
            || !coords[1].as_f64().is_some_and(|v| v.abs() <= 90.0)
        {
            return Err(invalid(format!("Malformed {source} event {id}")));
        }
        if rows.insert(id, f).is_some() {
            return Err(invalid(format!("Duplicate {source} ID {id}")));
        }
    }
    Ok(rows)
}

// Write fully before exposing a file. A hard link publishes an archive entry
// without replacing it. The live snapshot always has its own inode.
fn publish(path: &Path, bytes: &[u8], archive: bool) -> io::Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&tmp)?;
    let result = (|| {
        file.write_all(bytes)?;
        file.sync_all()?;
        if !archive {
            return fs::rename(&tmp, path);
        }
        #[cfg(unix)]
        {
            let mut permissions = file.metadata()?.permissions();
            permissions.set_readonly(true);
            file.set_permissions(permissions)?;
        }
        match fs::hard_link(&tmp, path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                if fs::read(path)? != bytes {
                    return Err(invalid(format!(
                        "Conflicting capture at {}",
                        path.display()
                    )));
                }
                Ok(())
            }
            other => other,
        }
    })();
    if archive || result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

fn save(root: &Path, next: &Value) -> io::Result<()> {
    events(next, "us")?;
    events(next, "eu")?;
    let name = capture_name(next)?;
    let archive = root.join("archive");
    let live = root.join("snapshot.json");
    fs::create_dir_all(&archive)?;
    // Serialize the read/check/replace sequence across concurrent refreshes.
    let writer = fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(archive.join(".refresh.lock"))?;
    writer.lock()?;
    match fs::read(&live) {
        Ok(bytes) => {
            let current: Value = serde_json::from_slice(&bytes)?;
            let previous = capture_name(&current)?;
            if previous >= name {
                return Err(invalid(
                    "New capture must be later than the current snapshot",
                ));
            }
            publish(&archive.join(previous), &bytes, true)?;
        }
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    let bytes = serde_json::to_vec(next)?;
    publish(&archive.join(name), &bytes, true)?;
    publish(&live, &bytes, false)
}

pub fn refresh() -> Result<(), String> {
    let us = fetch(USGS)?;
    let eu = fetch(EMSC)?;
    let snapshot = json!({"us": us, "eu": eu, "captured": Utc::now().to_rfc3339()});
    save(Path::new("."), &snapshot).map_err(|e| e.to_string())
}

fn changes(before: Events<'_>, after: Events<'_>) -> Value {
    let added: Vec<_> = after
        .keys()
        .filter(|id| !before.contains_key(**id))
        .collect();
    let removed: Vec<_> = before
        .keys()
        .filter(|id| !after.contains_key(**id))
        .collect();
    let mut changed = vec![];
    for (&id, old) in &before {
        let Some(new) = after.get(id) else { continue };
        let a = &old["properties"];
        let b = &new["properties"];
        let keys: BTreeSet<_> = a
            .as_object()
            .unwrap()
            .keys()
            .chain(b.as_object().unwrap().keys())
            .collect();
        let mut fields = json!({});
        for key in keys {
            if a.get(key) != b.get(key) {
                fields[key] = json!({"before": a[key], "after": b[key]});
            }
        }
        let x = &old["geometry"]["coordinates"];
        let y = &new["geometry"]["coordinates"];
        if x != y {
            fields["coordinates"] = json!({"before": x, "after": y});
        }
        if fields != json!({}) {
            changed.push(json!({"id": id, "fields": fields}));
        }
    }
    json!({"added": added, "removed": removed, "changed": changed})
}

fn compare_latest(root: &Path) -> io::Result<Value> {
    let current: Value = serde_json::from_slice(&fs::read(root.join("snapshot.json"))?)?;
    let name = capture_name(&current)?;
    let dir = root.join("archive");
    let mut previous = None;
    if dir.try_exists()? {
        for entry in fs::read_dir(&dir)? {
            let file = entry?.file_name();
            let Some(s) = file.to_str() else { continue };
            if s.len() == name.len() && s.ends_with("Z.json") && s < name.as_str() {
                previous = previous.max(Some(s.to_owned()));
            }
        }
    }
    let old: Option<Value> = match previous {
        Some(file) => {
            let record = serde_json::from_slice(&fs::read(dir.join(&file))?)?;
            if capture_name(&record)? != file {
                return Err(invalid(format!("Mismatched archive timestamp in {file}")));
            }
            Some(record)
        }
        None => None,
    };
    // A static release includes the diff, while raw history stays local.
    // Never show the bundled diff against a different capture.
    let bundled = root.join("revisions.json");
    if old.is_none() && bundled.try_exists()? {
        let saved: Value = serde_json::from_slice(&fs::read(bundled)?)?;
        if saved["to"] == current["captured"] {
            return Ok(saved);
        }
    }
    let mut result =
        json!({"from": old.as_ref().map(|v| &v["captured"]), "to": current["captured"]});
    for source in ["us", "eu"] {
        result[source] = changes(
            events(old.as_ref().unwrap_or(&current), source)?,
            events(&current, source)?,
        );
    }
    Ok(result)
}

pub fn revisions() -> Result<Value, String> {
    compare_latest(Path::new(".")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Value {
        json!({
            "captured": "2025-01-01T00:00:00Z",
            "us": {"features": [
                {"id": "b", "properties": {"time": 1, "mag": 5}, "geometry": {"coordinates": [1,2,3]}},
                {"id": "a", "properties": {"time": 2, "mag": 6}, "geometry": {"coordinates": [3,4,5]}}
            ]},
            "eu": {"features": [
                {"id": "a", "properties": {"time": "2025-01-01T00:00:00Z", "mag": 6}, "geometry": {"coordinates": [3,4,-5]}}
            ]}
        })
    }

    #[test]
    fn detects_changes_per_provider_and_preserves_the_original() {
        let root = std::env::temp_dir().join(format!(
            "seismicworld-{}-{}",
            std::process::id(),
            Utc::now().timestamp_micros()
        ));
        fs::create_dir(&root).unwrap();
        let mut data = sample();
        let original = serde_json::to_vec_pretty(&data).unwrap();
        let live = root.join("snapshot.json");
        fs::write(&live, &original).unwrap();
        let initial = compare_latest(&root).unwrap();
        assert!(initial["from"].is_null());
        assert_eq!(initial["us"]["added"], json!([]));
        let first = root.join("archive").join(capture_name(&data).unwrap());
        data["captured"] = json!("2025-01-02T00:00:00Z");
        data["us"]["features"][0]["properties"]["mag"] = json!(4.8);
        data["us"]["features"][1]["id"] = json!("c");
        save(&root, &data).unwrap();
        assert_eq!(fs::read(&first).unwrap(), original);
        let diff = compare_latest(&root).unwrap();
        assert_eq!(diff["from"], sample()["captured"]);
        assert_eq!(diff["to"], data["captured"]);
        assert_eq!(
            diff["us"],
            json!({"added": ["c"], "removed": ["a"], "changed": [
                {"id": "b", "fields": {"mag": {"before": 5,"after": 4.8}}}
            ]})
        );
        assert_eq!(diff["eu"], json!({"added": [],"removed": [],"changed": []}));
        let bundle = root.join("revisions.json");
        fs::write(&bundle, serde_json::to_vec(&initial).unwrap()).unwrap();
        assert_eq!(compare_latest(&root).unwrap(), diff);
        assert!(publish(&first, b"other", true).is_err());
        assert_eq!(fs::read(&first).unwrap(), original);
        let bytes = fs::read(&live).unwrap();
        data["captured"] = json!("2025-01-03T00:00:00Z");
        data["eu"]["features"] = json!([]);
        assert!(save(&root, &data).is_err());
        assert_eq!(fs::read(&live).unwrap(), bytes);
        fs::remove_dir_all(root.join("archive")).unwrap();
        assert!(compare_latest(&root).unwrap()["from"].is_null());
        fs::write(&bundle, serde_json::to_vec(&diff).unwrap()).unwrap();
        assert_eq!(compare_latest(&root).unwrap(), diff);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_ambiguous_ids_and_invalid_origins() {
        let mut data = sample();
        data["us"]["features"][0]["id"] = json!("a");
        assert!(events(&data, "us").is_err());
        data["eu"]["features"][0]["geometry"]["coordinates"][1] = json!(91);
        assert!(events(&data, "eu").is_err());
    }
}
