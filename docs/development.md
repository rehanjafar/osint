# Development

For the packaged app, [download the ZIP](https://github.com/rehanjafar/osint/releases/latest/download/Faultline.zip) and open the extracted index.html. Contributor commands run from the repository root with current stable Rust, Cargo, Node 24 and curl.

## Serve

```sh
cargo run --locked -- serve
```

Open the address printed by the server. Pass a port after `serve` to override the default. The API binds to IPv4 loopback. Hosted investigation links include event ID, capture timestamp, filters and replay cutoff. A file link is specific to the local machine.

| Request | Response |
| --- | --- |
| GET `/api/events?radius=80` | USGS reports with potential counterparts and status. Radius spans 0–500 km. Optional cutoff is inclusive Unix milliseconds. |
| GET `/api/revisions` | Provider changes between the most recent two captures. |
| GET `/signals.json` | Last generated hazard observations and proximity matches. |

## Update and package

```sh
cargo run --locked -- refresh
cargo run --locked --example signals
cargo run --locked --example export
node portable.mjs
```

Refresh fetches USGS and EMSC and archives local captures under `archive/`. The next command updates NASA observations. Export checks that the earthquake and hazard analyses refer to the same capture. The web bundle goes to `dist/` and the offline bundle to `portable/`. Rebuild both after changes.

For the checked-in capture, reproduce the hazard analysis offline with `cargo run --locked --example signals -- examples/eonet.json`. Inspect catalogue changes with `cargo run --locked -- revisions` or compare radii with `cargo run --locked --example sensitivity`.

## Verify

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked --all-targets
cargo build --locked
node test.mjs && node smoke.mjs
cargo run --locked --example export && node portable.mjs
npm ci
npx playwright install chromium --only-shell
npm run test:e2e
```

GitHub Actions checks the Rust service, a static project subpath and offline files. Successful main builds publish the tested archive as a versioned release.
