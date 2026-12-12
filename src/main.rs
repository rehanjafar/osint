mod history;
use serde_json::Value;
use std::{env, fs, path::Path};
use tiny_http::{Header, Method, Response, Server};

fn parameters(query: &str) -> Result<(f64, i64), ()> {
    let (mut radius, mut cutoff) = (80.0, i64::MAX);
    for field in query.split('&').filter(|s| !s.is_empty()) {
        let (key, value) = field.split_once('=').ok_or(())?;
        match key {
            "radius" => radius = value.parse().map_err(|_| ())?,
            "cutoff" => cutoff = value.parse().map_err(|_| ())?,
            _ => return Err(()),
        }
    }
    if !(0.0..=500.0).contains(&radius) || cutoff < 0 {
        return Err(());
    }
    Ok((radius, cutoff))
}
type Reply = (u16, &'static str, Vec<u8>);
const JSON: &str = "application/json";
fn static_file(root: &Path, path: &str) -> Option<Reply> {
    // Permit only literal build filenames, with no encoded or hidden segments.
    let relative = path.strip_prefix('/')?;
    let relative = relative.strip_suffix('/').unwrap_or(relative);
    if path.starts_with("//") || !root.symlink_metadata().ok()?.is_dir() {
        return None;
    }
    let mut file = root.to_owned();
    if !relative.is_empty() {
        for segment in relative.split('/') {
            if segment.is_empty()
                || segment.starts_with('.')
                || !segment
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
            {
                return None;
            }
            file.push(segment);
            if file.symlink_metadata().ok()?.is_symlink() {
                return None;
            }
        }
    }
    if file.is_dir() {
        file.push("index.html");
        if !file.symlink_metadata().ok()?.is_file() {
            return None;
        }
        // Relative links on a directory page need a trailing slash.
        if !path.ends_with('/') {
            return Some((308, "text/plain", Vec::new()));
        }
    } else if path.ends_with('/') || !file.is_file() {
        return None;
    }
    let mime = match file.extension()?.to_str()? {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "json" | "geojson" => JSON,
        "gz" => "application/octet-stream",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        _ => return None,
    };
    Some((200, mime, fs::read(file).ok()?))
}

fn route(url: &str) -> Reply {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    let failure = || (500, JSON, r#"{"error":"Catalogue unavailable"}"#.into());
    match path {
        "/api/events" => {
            let Ok((radius, cutoff)) = parameters(query) else {
                return (400, JSON, r#"{"error":"Invalid parameters"}"#.into());
            };
            let Some(data) = fs::read("snapshot.json")
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            else {
                return failure();
            };
            return (
                200,
                JSON,
                seismicworld::compare(&data, radius, cutoff)
                    .to_string()
                    .into_bytes(),
            );
        }
        "/api/revisions" | "/revisions.json" => {
            return history::revisions()
                .map(|v| (200, JSON, v.to_string().into_bytes()))
                .unwrap_or_else(|_| failure())
        }
        _ => {}
    }
    let dist = Path::new("dist");
    let legacy = matches!(
        path,
        "/" | "/index.html"
            | "/revisions.html"
            | "/signals.html"
            | "/style.css"
            | "/tour.js"
            | "/app.js"
            | "/match.mjs"
            | "/snapshot.json"
            | "/land.json"
            | "/signals.json"
    );
    let root = if legacy && !dist.exists() {
        Path::new(".")
    } else {
        dist
    };
    static_file(root, path).unwrap_or_else(|| (404, "text/plain", "Not found".into()))
}

fn main() -> Result<(), String> {
    let mut args = env::args().skip(1);
    match args.next().as_deref() {
        Some("refresh") => return history::refresh(),
        Some("revisions") => {
            println!("{}", history::revisions()?);
            return Ok(());
        }
        Some("serve") | None => {}
        _ => return Err("Usage: seismicworld [serve [port] | refresh | revisions]".into()),
    }
    let port = args
        .next()
        .unwrap_or("8080".into())
        .parse::<u16>()
        .map_err(|_| "Invalid port")?;
    let server = Server::http(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    println!("Listening at http://{}", server.server_addr());
    for req in server.incoming_requests() {
        let (status, mime, body) = if req.method() == &Method::Get {
            route(req.url())
        } else {
            (405, "text/plain", "GET only".into())
        };
        let mut response = Response::from_data(body)
            .with_status_code(status)
            .with_header(Header::from_bytes("X-SeismicWorld-API", "1").unwrap())
            .with_header(Header::from_bytes("Content-Type", mime).unwrap())
            .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap());
        if status == 308 {
            let (path, query) = req
                .url()
                .split_at(req.url().find('?').unwrap_or(req.url().len()));
            let location = format!("{path}/{query}");
            if !location.contains(['\r', '\n']) {
                if let Ok(header) = Header::from_bytes("Location", location) {
                    response = response.with_header(header);
                }
            }
        }
        let _ = req.respond(response);
    }
    Ok(())
}
#[test]
fn reject_invalid_queries() {
    for q in [
        "radius=NaN",
        "cutoff=-1",
        "radius=501",
        "cutoff=x",
        "other=1",
    ] {
        assert!(parameters(q).is_err())
    }
    assert_eq!(parameters("radius=20&cutoff=500"), Ok((20., 500)));
}

#[test]
fn static_pages_and_binary_data_stay_in_the_public_directory() {
    let tmp = env::temp_dir().join(format!(
        "seismicworld-site-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_micros()
    ));
    let site = tmp.join("dist");
    fs::create_dir_all(site.join("report")).unwrap();
    fs::write(site.join("report/index.html"), b"report").unwrap();
    fs::write(site.join("data.gz"), [31, 139, 8, 255]).unwrap();
    fs::write(tmp.join("private.json"), b"private").unwrap();
    assert_eq!(static_file(&site, "/report").unwrap().0, 308);
    assert_eq!(static_file(&site, "/report/").unwrap().2, b"report");
    assert_eq!(
        static_file(&site, "/data.gz"),
        Some((200, "application/octet-stream", vec![31, 139, 8, 255]))
    );
    for path in [
        "/../private.json",
        "/%2e%2e/private.json",
        "//report/",
        "/report/../data.gz",
        "/data.gz/",
    ] {
        assert!(static_file(&site, path).is_none());
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&tmp, site.join("outside")).unwrap();
        assert!(static_file(&site, "/outside/private.json").is_none());
    }
    fs::remove_dir_all(tmp).unwrap();
}
