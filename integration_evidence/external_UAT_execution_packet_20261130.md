# JUOG-UTUC01 UAT external execution packet — 2026-11-30

**Purpose:** complete only the remaining candidate-specific evidence and package the results for enterprise handoff. Reuse existing valid evidence. Do not repeat already completed independent/external reviews or measured scenarios solely to recreate them.

## 1. Current verified baseline

| Subject | Value / status | Required handling |
|---|---|---|
| PR #15 source candidate | `review/crf30-90-followup-unified-save-20261115` @ `73a4556b24291cb36e8800c4a99b372b5c30b759`; Draft / unmerged | Source of the v2.2.10 GAS and UI changes; not itself deployed to the fixture. |
| Final isolated integration candidate | `integration/final-uat-candidate-20261130` @ `df6d39e9c0451123d423ad3d6700442c2d1e3255` | Deployment branch `uat-fixture-isolated-20261109` points to the same commit. Python runtime unchanged; complete exact GAS Version 9 bundle imported, with isolated clasp allowlist. 60 offline endpoint groups pass. |
| UAT evidence branch | `review/pr15-authenticated-crf-integration-20261116`; latest crosswalk commit `d3721989ec5a626c57710a2df93ddd779916f687` | Evidence branch is separate from the final integration candidate. |
| Existing isolated app | `https://juog-utuc01-fixture-uat-20261109.streamlit.app/` | TEST01 / fictional data / notifications disabled. Sign-in to the approved account was observed on 2026-11-30. No case save or production action was performed in that session. |
| Fixture backend / spreadsheet | Apps Script readback: Script `1_oVuL1i6Kmyu5egp-iDHIku-nN5JxoQ1ySPSluAsNc2gCFXGvBSJGDAR`; deployment `AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z`; Version 9, 2026-11-28 00:32 JST; executes as owner / access configured for all users. Profile pins Sheet `1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs`; all Version 9 source hashes now match the final candidate. Direct Script Properties `SPREADSHEET_ID` readback remains open; existing live receipt reports the pinned Sheet ID. |
| Historical TEST project | Script `1lRscAYrtK-9rPXJKnAMnmRTcdlYEqN9FCxFxGn5G9NAWQL900HGtnG1R`, deployment `AKfycbwjtXwGtJ3OaWTi7G4tU0J3SWqnD6iYzko35NEJLfBCUMIEpetZokN8pAJI7fOTxgfd`, Version 12 / v2.2.10 (read-only record dated 2026-11-15) | Do not treat as the fixture’s current deployment without live readback. |
| Historical TEST workbook | `TEST_JUOG_UTUC_eCRF`, ID `1XEKihUvJBHP4BZNf8WMf14__zsiiZgY8ozFnhw_NZNE` | Metadata contains no `V3_Users`; it is not established as the current fixture-bound workbook. Do not write to it as a substitute. |
| ACL | TEST01 access was renewed through 2026-12-06 23:59 JST in the isolated fixture’s known ACL sheet | Reuse the existing row and approved identity. No permanent extension, ACL bypass or new principal without accountable fixture-owner provisioning. |
| Formal UAT | PASS 1 / FAIL 0 / BLOCKED 73 / NOT RUN 0 | Keep formal counts unchanged until each acceptance criterion is satisfied and adjudicated. Historic UAT67 is a separate register. |

**Integration state:** 2026-11-30 JST: final candidate and Streamlit deployment branch both pinned to df6d39e9c0451123d423ad3d6700442c2d1e3255. Python runtime is unchanged from c13bc and measured fixture; c13bc auto-update was observed and authenticated TEST01/30d CRF rendered. Imported all nine actual GAS Version 9 source files plus manifest, each matched by Git blob SHA1 from Apps Script version-history readback. No GAS deployment or ACL changes. Replaced raw PR GAS main (35c88d...) with live hardened main (4cb319...) to retain signed entry, single-lock wrappers, privacy and workbook guards. Exact hashes: integration_evidence/isolated_source_alignment_20261130.json. Historical live_6m_v2_20261129/evidence.json receipt reports the pinned Sheet ID and audit_verified; direct Script Properties readback remains outstanding. 60 offline endpoint regression groups pass; not formal live UAT. Existing live evidence is reusable within unchanged code/environment scope; retain per-row criteria and prior QA scope. Latest df6d39 source-only rollout log not separately observed; runtime files unchanged.

## 2. Existing evidence to reuse (do not rerun merely for completeness)

The evidence branch’s `integration_evidence/UAT_MAPPING.csv` is the row-level source. It retains all 74 acceptance criteria and now records component-level alignment to the final branch; shared test groups reduce repeated execution while preserving each row’s criterion. Formal statuses remain unchanged pending row-level acceptance and adjudication. Supporting records include:

- Nakamoto-sensei’s signed pre-UAT QA photos and the completed external/independent checks are preserved as already-completed evidence: PR comments `7134924631`, `7135183051`, `7135220940` and `qa_completion_reported_by_PI_20261129.md`. Reuse them; do not rerun or request duplicate approval. Their reviewed code/scope was recorded as `4cf8ea66220c06be3fc8b593464c57cff9ae8be1`; link only where that scope and the present candidate are demonstrably equivalent. The PI’s P01–P08 decision is also retained.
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
1. exact candidate/source/environment tuple and build/deploy provenance;
2. the 74-row `UAT_MAPPING.csv` with direct evidence references and per-row status;
3. original signed QA/external review evidence and its already completed outcome (no duplicate review);
4. new external-run evidence only for the missing scopes above;
5. data/access, backup/restore, rollback, incident, change-control and operations procedures;
6. a residual-risk and regulatory applicability assessment by accountable quality/regulatory personnel;
7. final UAT report with PASS/FAIL/BLOCKED/NOT RUN counts and explicit unresolved issues.

The external tester may recommend row outcomes; the designated QA authority records the final independent disposition. No production deployment, production data, main branch or cutover is in scope. UAT completion and production authorization remain separate decisions.
