//! Run with `cargo run --example sensitivity -- [snapshot.json]`.
use seismicworld::compare;
use serde_json::Value;
use std::{
    collections::BTreeMap,
    env,
    error::Error,
    fs,
    io::{self, Write},
};

const RADII: [u16; 5] = [5, 20, 40, 80, 150];

fn event_id(row: &Value, index: usize) -> String {
    let p = &row["p"];
    match (p["net"].as_str(), p["code"].as_str()) {
        (Some(net), Some(code)) => format!("{net}{code}"),
        _ => format!("row-{}", index + 1),
    }
}

fn report(data: &Value, mut out: impl Write) -> io::Result<()> {
    writeln!(
        out,
        "   km    Total   Unpaired   Candidate   Shared origin likely   Ambiguous   Changed"
    )?;
    let mut previous = Vec::new();
    let mut transitions = BTreeMap::<_, Vec<String>>::new();
    for (step, radius) in RADII.into_iter().enumerate() {
        let Value::Array(rows) = compare(data, radius.into(), i64::MAX) else {
            unreachable!("compare always returns an array")
        };
        let mut changed = 0;
        // Radius affects only the options and status, never the USGS row order.
        for (i, (old, new)) in previous.iter().zip(&rows).enumerate() {
            let state = |row: &Value| {
                (
                    row["status"].as_str().unwrap().to_owned(),
                    row["options"].as_array().unwrap().len(),
                )
            };
            let (before, after) = (state(old), state(new));
            if before != after {
                changed += 1;
                transitions
                    .entry((RADII[step - 1], radius, before, after))
                    .or_default()
                    .push(event_id(new, i));
            }
        }
        let count = |status: &str| rows.iter().filter(|r| r["status"] == status).count();
        let delta = if step == 0 {
            "-".into()
        } else {
            changed.to_string()
        };
        writeln!(
            out,
            "{radius:5} {:8} {:10} {:11} {:22} {:11} {delta:>9}",
            rows.len(),
            count("Unpaired"),
            count("Candidate"),
            count("Shared origin likely"),
            count("Ambiguous")
        )?;
        previous = rows;
    }
    for ((from, to, (old, n), (new, m)), ids) in transitions {
        writeln!(
            out,
            "\n{from} -> {to} km   {old} -> {new}   (options {n} -> {m}, events {})",
            ids.len()
        )?;
        for group in ids.chunks(6) {
            writeln!(out, "  {}", group.join("  "))?;
        }
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let path = env::args_os()
        .nth(1)
        .unwrap_or_else(|| "snapshot.json".into());
    let data: Value = serde_json::from_slice(&fs::read(path)?)?;
    if !data["us"]["features"].is_array() || !data["eu"]["features"].is_array() {
        return Err("Expected us.features and eu.features arrays".into());
    }
    report(&data, io::stdout().lock())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn shows_changes_even_when_ambiguity_persists() {
        let events: Vec<_> = [0.1, 0.3, 0.6]
            .iter()
            .map(|lon| {
                json!({
                    "properties": {"time": "1970-01-01T00:00:00Z", "auth": "EMSC"},
                    "geometry": {"coordinates": [lon, 0]}
                })
            })
            .collect();
        let data = json!({
            "us": {"features": [{
                "properties": {"time": 0, "net": "us", "code": "123"},
                "geometry": {"coordinates": [0, 0]}
            }]},
            "eu": {"features": events}
        });
        let mut output = Vec::new();
        report(&data, &mut output).unwrap();
        let text = String::from_utf8(output).unwrap();
        assert!(text.contains("5 -> 20 km   Unpaired -> Candidate"));
        assert!(text.contains("20 -> 40 km   Candidate -> Ambiguous"));
        assert!(text.contains("40 -> 80 km   Ambiguous -> Ambiguous   (options 2 -> 3"));
        assert_eq!(text.matches("us123").count(), 3);
    }
}
