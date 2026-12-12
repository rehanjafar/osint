mod history;
use serde_json::Value;
use std::{env, fs};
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
type Reply = (u16, &'static str, String);
const JSON: &str = "application/json";
fn route(url: &str) -> Reply {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    let failure = || (500, JSON, r#"{"error":"Catalogue unavailable"}"#.into());
    let mime = match path {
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
                faultline::compare(&data, radius, cutoff).to_string(),
            );
        }
        "/api/revisions" | "/revisions.json" => {
            return history::revisions()
                .map(|v| (200, JSON, v.to_string()))
                .unwrap_or_else(|_| failure())
        }
        "/" | "/index.html" | "/revisions.html" | "/signals.html" => "text/html; charset=utf-8",
        "/style.css" => "text/css",
        "/tour.js" | "/app.js" | "/match.mjs" => "text/javascript",
        "/snapshot.json" | "/land.json" | "/signals.json" => JSON,
        _ => return (404, "text/plain", "Not found".into()),
    };
    let file = if path == "/" {
        "index.html"
    } else {
        &path[1..]
    };
    fs::read_to_string(file)
        .map(|s| (200, mime, s))
        .unwrap_or_else(|_| failure())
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
        _ => return Err("Usage: faultline [serve [port] | refresh | revisions]".into()),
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
        let _ = req.respond(
            Response::from_string(body)
                .with_status_code(status)
                .with_header(Header::from_bytes("X-Faultline-API", "1").unwrap())
                .with_header(Header::from_bytes("Content-Type", mime).unwrap())
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap()),
        );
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
