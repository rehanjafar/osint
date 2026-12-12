use seismicworld::compare;
use serde_json::{json, Value};

fn event(id: &str, properties: Value, lon: f64, lat: f64) -> Value {
    json!({
        "id": id,
        "properties": properties,
        "geometry": {"type": "Point", "coordinates": [lon, lat]}
    })
}

fn feeds(us: Vec<Value>, eu: Vec<Value>) -> Value {
    json!({"us": {"features": us}, "eu": {"features": eu}})
}

#[test]
fn scrubbing_a_cluster_recomputes_both_directions_without_losing_feed_order() {
    // Synthetic mainshock and aftershock off Japan, in newest-first order.
    let start = 1_735_689_600_000_i64; // 2025-01-01 00:00:00 UTC
    let data = feeds(
        vec![
            event(
                "us2",
                json!({"time":start+42_500, "net":"us", "mag":4.8}),
                142.24,
                38.0,
            ),
            event(
                "us1",
                json!({"time":start, "net":"us", "mag":6.3}),
                142.0,
                38.0,
            ),
        ],
        vec![
            event(
                "eu2",
                json!({"time":"2025-01-01T00:00:43.200Z", "auth":"JMA", "mag":4.9}),
                142.27,
                38.0,
            ),
            event(
                "eu1",
                json!({"time":"2025-01-01T00:00:01Z", "auth":"NEIC", "mag":6.3}),
                142.08,
                38.0,
            ),
        ],
    );

    let early = compare(&data, 16.0, start + 42_499);
    assert_eq!(early.as_array().unwrap().len(), 1);
    assert_eq!(early[0]["status"], "Shared origin likely");

    // The second US report can also claim eu1. That overrides attribution.
    let overlap = compare(&data, 16.0, start + 42_500);
    assert_eq!(overlap[0]["status"], "Ambiguous");
    assert_eq!(overlap[1]["status"], "Ambiguous");
    assert_eq!(overlap[0]["options"][0]["seconds"], 41.5);

    // A second EU report does not resolve the competition for eu1.
    let end = start + 43_200;
    let wide = compare(&data, 16.0, end);
    assert_eq!(wide[0]["status"], "Ambiguous");
    assert_eq!(wide[1]["status"], "Ambiguous");
    assert_eq!(wide[0]["options"].as_array().unwrap().len(), 2);
    assert_eq!(wide[0]["options"][0]["q"]["auth"], "JMA");
    assert_eq!(wide[0]["options"][1]["q"]["auth"], "NEIC");
    assert_eq!(wide[1]["options"].as_array().unwrap().len(), 1);

    let narrow = compare(&data, 10.0, end);
    assert_eq!(narrow[0]["p"]["mag"], 4.8);
    assert_eq!(narrow[0]["status"], "Candidate");
    assert_eq!(narrow[0]["options"][0]["seconds"], 0.7);
    assert_eq!(narrow[1]["status"], "Shared origin likely");
    assert_eq!(compare(&data, 16.0, start + 42_499), early);
}

#[test]
fn identical_properties_do_not_merge_distinct_reports() {
    let us = json!({"time":0});
    let eu = json!({"time":"1970-01-01T00:00:00Z"});
    let mut data = feeds(
        vec![event("a", us.clone(), 0.0, 0.0), event("b", us, 5.0, 0.0)],
        vec![
            event("c", eu.clone(), 0.0, 0.0),
            event("d", eu.clone(), 5.0, 0.0),
        ],
    );
    let rows = compare(&data, 10.0, 0);
    assert_eq!(rows[0]["status"], "Candidate");
    assert_eq!(rows[1]["status"], "Candidate");

    data["eu"]["features"]
        .as_array_mut()
        .unwrap()
        .push(event("e", eu, 0.0, 0.0));
    let rows = compare(&data, 10.0, 0);
    assert_eq!(rows[0]["status"], "Ambiguous");
    assert_eq!(rows[0]["options"].as_array().unwrap().len(), 2);
    assert_eq!(rows[1]["status"], "Candidate");
}

#[test]
fn opposite_meridians_near_the_pole_are_close() {
    // The shortest path goes over the pole and spans only 0.2 degrees.
    let data = feeds(
        vec![event("a", json!({"time":0}), 90.0, 89.9)],
        vec![event(
            "b",
            json!({"time":"1970-01-01T00:00:00Z"}),
            -90.0,
            89.9,
        )],
    );
    let rows = compare(&data, 23.0, 0);
    let km = rows[0]["options"][0]["km"].as_f64().unwrap();
    assert!((km - 22.239).abs() < 0.001);
    assert_eq!(compare(&data, 22.0, 0)[0]["status"], "Unpaired");
}

#[test]
fn equivalent_positions_match_at_zero_radius() {
    for (lon, other_lon, lat) in [
        (180.0, -180.0, 12.0),
        (25.0, -120.0, 90.0),
        (75.0, 0.0, -90.0),
    ] {
        let data = feeds(
            vec![event("a", json!({"time":0}), lon, lat)],
            vec![event(
                "b",
                json!({"time":"1970-01-01T00:00:00Z"}),
                other_lon,
                lat,
            )],
        );
        let rows = compare(&data, 0.0, 0);
        assert_eq!(rows[0]["status"], "Candidate");
        assert_eq!(rows[0]["options"][0]["km"], 0.0);
    }
}

#[test]
fn invalid_coordinates_in_either_feed_cannot_create_matches() {
    let us = json!({"time":0});
    let eu = json!({"time":"1970-01-01T00:00:00Z"});
    let data = feeds(
        vec![
            event("us1", us.clone(), 0.0, 90.0),
            event("us2", us.clone(), 0.0, 90.01),
            event("us3", us, -181.0, 90.0),
        ],
        vec![
            event("eu1", eu.clone(), 0.0, 90.01),
            event("eu2", eu, 181.0, 90.0),
        ],
    );
    let rows = compare(&data, 80.0, 0);
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["status"], "Unpaired");
}
