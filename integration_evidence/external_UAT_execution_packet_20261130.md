# JUOG-UTUC01 UAT external execution packet — 2026-11-30

**Purpose:** complete only the remaining candidate-specific evidence and package the results for enterprise handoff. Reuse existing valid evidence. Do not repeat already completed independent/external reviews or measured scenarios solely to recreate them.

## 1. Current verified baseline

| Subject | Value / status | Required handling |
|---|---|---|
| PR #15 code candidate | `review/crf30-90-followup-unified-save-20261115` @ `73a4556b24291cb36e8800c4a99b372b5c30b759`; Draft / unmerged | Pin as a code candidate only. Do not claim it is what the fixture is running. |
| UAT evidence branch | `review/pr15-authenticated-crf-integration-20261116` @ `3fbfcb122ed4b56703009afb116805f28eed16fb` | Evidence and crosswalk branch; it differs from PR #15 HEAD. |
| Existing isolated app | `https://juog-utuc01-fixture-uat-20261109.streamlit.app/` | TEST01 / fictional data / notifications disabled. Sign-in to the approved account was observed on 2026-11-30. No case save or production action was performed in that session. |
| Fixture backend / spreadsheet | Exact active Script ID, deployment ID, source hash and bound Spreadsheet ID have **not** been read back as one tuple | First task: inventory read-only. Do not infer from version label or from a different TEST project. |
| Historical TEST project | Script `1lRscAYrtK-9rPXJKnAMnmRTcdlYEqN9FCxFxGn5G9NAWQL900HGtnG1R`, deployment `AKfycbwjtXwGtJ3OaWTi7G4tU0J3SWqnD6iYzko35NEJLfBCUMIEpetZokN8pAJI7fOTxgfd`, Version 12 / v2.2.10 (read-only record dated 2026-11-15) | Do not treat as the fixture’s current deployment without live readback. |
| Historical TEST workbook | `TEST_JUOG_UTUC_eCRF`, ID `1XEKihUvJBHP4BZNf8WMf14__zsiiZgY8ozFnhw_NZNE` | Metadata contains no `V3_Users`; it is not established as the current fixture-bound workbook. Do not write to it as a substitute. |
| ACL | TEST01 access was renewed through 2026-12-06 23:59 JST in the isolated fixture’s known ACL sheet | Reuse the existing row and approved identity. No permanent extension, ACL bypass or new principal without accountable fixture-owner provisioning. |
| Formal UAT | PASS 1 / FAIL 0 / BLOCKED 73 / NOT RUN 0 | Keep formal counts unchanged until each acceptance criterion is satisfied and adjudicated. Historic UAT67 is a separate register. |

Before executing a test, record the actual running Streamlit commit, GAS Script/deployment/version/source hash, Sheet ID/schema, TEST label, ACL identity/role/facility/expiry, clock/time zone, and SMTP-disabled state. Preserve redacted read-only evidence of the binding. If the environment cannot be pinned, stop before any write.

## 2. Existing evidence to reuse (do not rerun merely for completeness)

The evidence branch’s `integration_evidence/UAT_MAPPING.csv` is the row-level source. Supporting records include:

- Nakamoto-sensei signed pre-UAT QA photos and PI-reported completed external/independent checks: PR #15 comments `7134924631` and `7135183051`, plus `qa_completion_reported_by_PI_20261129.md`. Treat these reviews as completed. Link them to their covered scope; do not ask the reviewers to repeat them.
- Three-screen draft / response-loss recovery and append-only audit comparisons: `live_20261126_30d/`, `live_20261127_90d/`, `live_6m_v2_20261129/`, and `pending_draft_reconcile_20261129/`.
- Logout, reauthentication and server-side recovery observations: `session_reauth_live_20261129/evidence.json`; section-correction and recovery UI observations: `live_correction_unblock_20261129/` and `live_recovery_display_20261129/`.
- Sanitized latency and save-state evidence: `live_timing_20261129/`; negative validation and no-write comparisons are cross-referenced in PR comments and the UAT map.
- Offline regression/CI results remain software regression evidence. Do not substitute them for live Sheets or transport tests.
- Application-level dropped-response injection is not an actual network/TCP interruption. Preserve it as valid evidence for its narrower acceptance scope.

For each evidence item already linked to a row, retain the file, timestamp, tested version/environment and observed outcome. Change a row to PASS only when all criteria in that row are met for the pinned candidate, or when the existing evidence is shown to cover those criteria and that candidate.

## 3. Remaining isolated execution

### A. Cross-principal / cross-facility denial

**Precondition:** fixture owner supplies or provisions a real second test identity in the isolated ACL, with a distinct facility or the wrong role for the target fixture. Use only a fictional case. Do not impersonate a person or alter a real user’s role.

**Procedure:** retain the owner session and start a separate clean browser profile/session for the second identity; attempt only the least-privilege case lookup and the specific unauthorized read/edit path. Capture the visible/API denial. Independently read the relevant case-owner, draft, CRF and audit ranges before and after.

**Acceptance:** unauthorized identity receives denial; no protected case contents are returned; no CRF, draft, version, business audit or notification is written; ACL and facility scope remain unchanged except for the separately approved test identity provisioning. Include identity pseudonym, facility/role, ACL snapshot/hash, request time, request path, sanitized response and before/after comparison hashes.

### B. Genuine transport interruption and recovery

**Precondition:** pinned isolated deployment, known fictional draft, approved network interruption control, and a second observer session that can read Sheets without editing. Keep SMTP disabled.

**Procedure:** perform one controlled save on a named CRF/visit. Disconnect the browser’s network while the request is in flight (browser Offline control or equivalent controlled fault proxy). Restore connectivity, authenticate normally if required, and use the application’s recovery/readback path. Do not blindly resend or mint a new operation UUID. Independently read the CRF/draft/audit/operation rows and compare to the pre-test snapshot.

**Acceptance:** the UI never falsely reports success; after reconnect it either proves the original operation committed once (same operation/UUID, matching payload/version/audit) or reports unsaved and permits one safe same-operation retry. No duplicate body/audit/operation rows, no lost acknowledged data, no unexpected notification. Save a timestamped network-fault record and redacted request/result trace. Label this separately from prior application-level response-discard tests.

### C. Same-Version concurrent correction

**Precondition:** same pinned candidate and fictional case; two independent browser sessions authenticated under authorized test identities; both begin from the same current record Version. Keep both sessions’ payloads distinguishable and synthetic.

**Procedure:** prepare different corrections against the same expected Version, then submit them as close together as possible. Do not use test code that serializes calls before they reach the server. Read the record body, CRFSubmissionAudit, INTENT/COMMIT (or equivalent operation log), and both UI receipts independently.

**Acceptance:** exactly one successor Version is committed; the other session receives an explicit stale-Version/conflict result and cannot overwrite the winner. The committed payload and actor match one receipt; every UUID/operation appears once; audit/version chain is continuous; loser’s draft remains safely recoverable. Preserve both session traces, timing, before/after Sheet snapshots and computed row/payload hashes.

### D. Other blocked rows

Use `integration_evidence/UAT_MAPPING.csv` prerequisites and do not repeat rows already fully supported:

- For nominal 12–24 month visits, use an approved wholly fictional older baseline or a separately authorized test clock. Never weaken future-date validation or rewrite existing baseline history.
- MAIL-02/03 remain blocked while SMTP is intentionally disabled. They require an owner-designated restricted test mailbox and a controlled one-message success/failure/unknown-outcome test. Do not enable broad outbound mail.
- BACKUP-01 requires a restore rehearsal to a protected isolated copy with CRF, version, audit, attachment and session-revocation integrity checks. A backup file/readback alone is not restore evidence.
- Complete only the remaining protocol/clinical, privacy, version-pinning, operational-owner, retention, incident, training and supplier-responsibility evidence identified per row. Do not present engineering analysis as a regulatory/GCP certification.

## 4. Evidence bundle and final adjudication

For each run, save: protocol/test ID; tester and independent witness; date/time/time zone; candidate and environment manifest; prerequisites; exact steps; expected/observed result; sanitized screenshots/logs; before/after Sheet ranges and hashes; UUID/version/actor/facility/ACL references; deviation/defect and retest references; reviewer disposition.

Deliver one read-only package containing:
1. pinned source commit and build/deploy provenance;
2. the 74-row `UAT_MAPPING.csv` with direct evidence references and per-row status;
3. original signed QA/external review evidence and its already completed outcome (no duplicate review);
4. new external-run evidence only for the missing scopes above;
5. data/access, backup/restore, rollback, incident, change-control and operations procedures;
6. a residual-risk and regulatory applicability assessment by accountable quality/regulatory personnel;
7. final UAT report with PASS/FAIL/BLOCKED/NOT RUN counts and explicit unresolved issues.

The external tester may recommend row outcomes; the designated QA authority records the final independent disposition. No production deployment, production data, main branch or cutover is in scope. UAT completion and production authorization remain separate decisions.
