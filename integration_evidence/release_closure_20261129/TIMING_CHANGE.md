# Bounded timing instrumentation

Code change: isolate per-action lock acquisition/timeout, transport duration and total locked call duration using monotonic time. No request/response data, URLs, actor IDs, UUIDs, exception contents, credentials or signatures are logged. Existing route allowlist runs before timing. Sink failure is ignored so logging cannot change a verified response. Fresh signing, ownership/ACL, lock boundaries, replay/expiry and canonical retry are unchanged.

Regression executed 2026-11-29: Python251 (76+20+43+112); GAS60groups; identity14; all seven offline suites exit0. Two new tests verify output contains only four allowed fields and that a failed logging sink cannot alter success. Existing rejection and concurrency tests rerun.

Instrumentation has NOT been deployed to the fixture in this commit. No measured root cause or timeout resolution is claimed. Existing completed live evidence remains valid within its recorded scope. Next: CI success, scoped fixture mirror of this file, then one signed read and a changed-section save with sanitized timing logs. Retain pipeline parent/child phase durations separately; do not add nested totals.
