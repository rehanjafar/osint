//! Build the public files in legacy-dist/ with `cargo run --locked --example export`.
#[allow(dead_code)]
#[path = "../src/history.rs"]
mod history;

use serde_json::Value;
use std::{error::Error, fs, path::Path};

const FILES: &[&str] = &[
    "comparison.html",
    "app.js",
    "tour.js",
    "style.css",
    "match.mjs",
    "land.json",
    "snapshot.json",
    "revisions.html",
    "revisions.json",
    "signals.html",
    "signals.json",
];

fn export(root: &Path, revisions: &Value) -> Result<(), Box<dyn Error>> {
    // Load every input before writing, so a missing feed cannot leave a partial site.
    let mut assets = Vec::new();
    for &name in FILES {
        let bytes = if name == "revisions.json" {
            serde_json::to_vec(revisions)?
        } else {
            let path = root.join(name);
            let metadata = path
                .symlink_metadata()
                .map_err(|e| format!("{name}: {e}"))?;
            if !metadata.is_file() {
                return Err(format!("Expected regular file: {name}").into());
            }
            fs::read(path).map_err(|e| format!("{name}: {e}"))?
        };
        if name.ends_with(".json") {
            let data: Value = serde_json::from_slice(&bytes).map_err(|e| format!("{name}: {e}"))?;
            if name == "snapshot.json" && data["captured"] != revisions["to"] {
                return Err("Snapshot changed during export. Run the export again.".into());
            }
            if name == "signals.json" && data["captured"] != revisions["to"] {
                return Err("Signals refer to another snapshot. Run cargo run --locked --example signals before exporting.".into());
            }
        }
        assets.push((name, bytes));
    }

    let out = root.join("legacy-dist");
    if !out.try_exists()? {
        fs::create_dir(&out)?;
    }
    if !out.symlink_metadata()?.is_dir() {
        return Err("Expected legacy-dist/ to be a directory".into());
    }
    // Refuse to publish or delete unrelated files left in an existing output directory.
    for item in fs::read_dir(&out)? {
        let file = item?;
        if !file.file_type()?.is_file()
            || !FILES.contains(&file.file_name().to_string_lossy().as_ref())
        {
            return Err(format!(
                "Unexpected entry in legacy-dist/: {}",
                file.path().display()
            )
            .into());
        }
    }
    for (name, bytes) in assets {
        fs::write(out.join(name), bytes)?;
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    export(Path::new("."), &history::revisions()?)?;
    println!("Exported {} public files to legacy-dist/", FILES.len());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn includes_only_public_files_and_uses_the_current_diff() {
        let root = std::env::temp_dir().join(format!(
            "seismicworld-export-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_micros()
        ));
        fs::create_dir(&root).unwrap();
        for name in FILES {
            fs::write(root.join(name), r#"{"captured":"2026-01-01T00:00:00Z"}"#).unwrap();
        }
        fs::create_dir(root.join("archive")).unwrap();
        fs::write(root.join("private.txt"), "local only").unwrap();
        let diff = json!({"to":"2026-01-01T00:00:00Z","from":null});
        export(&root, &diff).unwrap();
        let out = root.join("legacy-dist");
        assert_eq!(fs::read_dir(&out).unwrap().count(), FILES.len());
        assert!(!out.join("private.txt").exists());
        assert!(!out.join("archive").exists());
        let stored: Value =
            serde_json::from_slice(&fs::read(out.join("revisions.json")).unwrap()).unwrap();
        assert_eq!(stored, diff);
        assert!(export(&root, &json!({"to":"stale"})).is_err());
        fs::write(root.join("signals.json"), r#"{"captured":"older"}"#).unwrap();
        assert!(export(&root, &diff).is_err());
        fs::copy(out.join("signals.json"), root.join("signals.json")).unwrap();
        fs::write(out.join("extra.txt"), "unexpected").unwrap();
        assert!(export(&root, &diff).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
