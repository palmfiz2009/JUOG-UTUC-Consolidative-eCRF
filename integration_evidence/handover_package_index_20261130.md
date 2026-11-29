# JUOG-UTUC01 EDC handover package index — 2026-11-30

**Status: NOT RELEASE-READY.** This index organizes existing evidence; it does not replace UAT adjudication, independent QA, regulatory assessment, or production approval.

## Candidate and environment identities

| Item | Identified value | Evidence / limitation |
|---|---|---|
| PR #15 candidate | `review/crf30-90-followup-unified-save-20261115` @ `73a4556b24291cb36e8800c4a99b372b5c30b759` | PR #15 remains Draft, open, unmerged. |
| UAT evidence branch | `review/pr15-authenticated-crf-integration-20261116` @ `7247c555f682e4b22771625c75eac0f68e498e30` | This is not PR #15 HEAD. |
| Isolated Streamlit fixture | `https://juog-utuc01-fixture-uat-20261109.streamlit.app/` | Distinct from `juog-utuc01-uat.streamlit.app`; fixture is labelled TEST01 / fictional data / notifications disabled. |
| PR TEST GAS project | Script `1lRscAYrtK-9rPXJKnAMnmRTcdlYEqN9FCxFxGn5G9NAWQL900HGtnG1R`; deployment `AKfycbwjtXwGtJ3OaWTi7G4tU0J3SWqnD6iYzko35NEJLfBCUMIEpetZokN8pAJI7fOTxgfd`; Version 12, v2.2.10 | Read-only management-page evidence dated 2026-11-15. Its source is not the PR #15 latest HEAD; it is not verified as the fixture's current backend. |
| Designated TEST workbook in PR records | `1XEKihUvJBHP4BZNf8WMf14__zsiiZgY8ozFnhw_NZNE` (`TEST_JUOG_UTUC_eCRF`) | Separate from the currently used isolated fixture workbook: its 12-tab metadata has no `V3_Users`, while the 2026-11-29 fixture ACL renewal records a `V3_Users!G2` update. Do not treat these as the same binding. |
| Fixture GAS version | Version 9 is reported in the 2026-11-29 live evidence | Exact active Script ID, deployment ID, bound Spreadsheet ID, and current source hash are not established by the PR #15 HEAD or this index. |
| Fixture ACL | TEST01 / facility TEST01; existing principal expiry extended only through 2026-12-06 23:59 JST | See `access_renewal_20261129.md` and PR comment 7252403766. No second approved test principal is identified here. |

**Version pinning gate:** do not call the deployed fixture and PR #15 the same candidate until the exact Streamlit source commit, active GAS Script/deployment/version/source hash, bound Spreadsheet ID, and ACL configuration are read back together and recorded.

## Formal UAT register

- Source of truth: `integration_evidence/UAT_MAPPING.csv` (74 rows).
- Formal result recorded at the latest evidence checkpoint: **PASS 1 / FAIL 0 / BLOCKED 73 / NOT RUN 0**. Do not add these to the separate historic UAT67 register.
- Signed pre-UAT photo evidence and the PI-reported completed independent/external reviews are recorded in the ledger and PR comments `7134924631` / `7135183051`. Do not request or repeat those reviews. Their existence does not manufacture result-specific approval for evidence collected after the review or make the deployed-candidate scope match.
- Existing measured autosave/recovery evidence, including 30d/90d/6m, is linked from the UAT rows and retained under `integration_evidence/live_*` and `integration_evidence/pending_draft_reconcile_20261129/`. Application-level response discard/reconciliation is explicitly distinguished from a real TCP/network disconnect.
- Release blocker inventory and separation of UAT67 from UAT74: `integration_evidence/release_closure_20261129/README.md` and `UAT67_TO_UAT74.csv`.

## Evidence and release materials already in this repository

- Requirement-by-requirement evidence map: `integration_evidence/UAT_MAPPING.csv`
- Independent/external review report as reported by PI; signed-photo references: `integration_evidence/qa_completion_reported_by_PI_20261129.md`, PR comments 7134924631 and 7135183051
- Live autosave, recovery and audit comparisons: `integration_evidence/live_20261126_30d/`, `live_20261127_90d/`, `live_6m_v2_20261129/`, `pending_draft_reconcile_20261129/`
- Session renewal and ACL scope: `integration_evidence/access_renewal_20261129.md`
- Recovery, timing and change notes: `integration_evidence/live_recovery_display_20261129/`, `live_timing_20261129/`, `release_closure_20261129/TIMING_CHANGE.md`
- Existing clinical/protocol coverage and discrepancies: `integration_evidence/clinical_coverage.json`, `clinical_differences.json`, `clinical_witnesses.json`
- Release restrictions and remaining actions: `integration_evidence/release_closure_20261129/README.md`
- Existing release guides: `RELEASE_v2.2.9_INTEGRATED_EDC_GUIDE.md`, `UAT_CHECKLIST.md`

## Open gates before a truthful 74/74 and enterprise handoff

1. Pin the exact deployed Streamlit/GAS/Sheet tuple to the candidate and reconcile its source hash. PR #15 is not merged; the fixture is a separate selectively updated deployment.
2. Run wrong-actor and wrong-facility denial with a second, real authorized test principal and inspect the independently read Sheet/audit state. Do not impersonate a person or fabricate an account.
3. Inject a genuine browser/network transport interruption during a save, recover with the same operation/UUID, and independently compare Sheet rows and append-only audit. Existing dropped-response exercises are useful evidence but are not TCP disconnection.
4. Run the same-Version concurrent correction with two independent sessions, prove one accepted successor and one conflict, then compare body/audit/operation rows. Do not mark from offline/concurrency simulation.
5. Resolve the future-date visit fixture condition without weakening clinical date validation; the existing JUOG-901 baseline makes later planned visits future-dated.
6. MAIL-02/03 require an explicitly scoped restricted test mailbox and actual success/failure measurement; outbound mail remains disabled.
7. BACKUP-01 needs a restore rehearsal on a protected isolated copy, including audit/version integrity and old-session invalidation. An existing backup alone is not restore evidence.
8. Map approved protocol/clinical decisions and actual execution evidence to each row; retain completed pre-UAT QA evidence and obtain only the outcome-specific review needed for the final candidate.
9. Complete operational owner/contact, retention, incident, change-control, training and supplier responsibility records; assess applicable GCP and regulatory controls without calling the result a certification unless supported by the competent quality/regulatory authority.

## Production boundary

No production cutover is authorized by this package. Keep production, main, and real-case data unchanged. UAT completion and production approval are separate decisions.
