# SeismicWorld development

The public site is [SeismicWorld](https://rehanjafar.github.io/SeismicWorld/). Use current stable Rust, Cargo and Node 24 for development. Run commands from the repository root.

## Start the site

```sh
node build.mjs && cargo run --locked -- serve
```

Open the address printed by the server. The static site reads USGS and NASA directly. The server also exposes the saved USGS/EMSC comparison under `/api/events` and capture changes under `/api/revisions`. The GitHub Pages build uses browser matching on the same frozen comparison data.

## Reproduce the archive

```sh
cargo run --locked --example historical
gzip -cn historical.json > historical.gz
node build.mjs
```

The Rust importer reads the NOAA catalogue in pages. Inspect the mapped total, omitted coordinates, precision and capture dates before publishing a new archive. Update the coverage page and README when the totals change. The client decompresses historical.gz using DecompressionStream.

## Refresh the separate comparison sample

```sh
cargo run --locked -- refresh
cargo run --locked --example signals
cargo run --locked -- revisions > revisions.json
node build.mjs
```

Local captures stay in archive/. Preserve an original copy before replacing a checked-in snapshot. The sensitivity example compares association thresholds across the same records.

## Verify and publish

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked --all-targets
cargo build --locked
node build.mjs
node --test catalog.test.mjs feeds.test.mjs
node test.mjs && node smoke.mjs
npm ci
npx playwright install chromium --only-shell
npm run test:e2e
```

Use a clean build directory for publication. Copy only the generated dist contents to the SeismicWorld directory of the portfolio repository, review that isolated diff and verify the public routes after merge. The legacy portable exporter packages the frozen comparison only.
