# Repository guidance

Use the commands in `.github/workflows/checks.yml`, including Rust formatting, Clippy, tests/build, Node checks and the browser suite. Keep live, cached and historical observations distinguishable; missing records do not prove that no event occurred.
Define an observable completion criterion before a behavior change. Use a small regression test or a real interaction when it provides meaningful evidence. Report checks actually run and any blockers; do not weaken checks to obtain a pass.

Keep persistent instructions limited to project facts, constraints and commands that are not reliably discoverable. Put enforceable requirements in tests or CI, and read detailed documentation only when relevant.
