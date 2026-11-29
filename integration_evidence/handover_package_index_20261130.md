# JUOG-UTUC01 EDC handover package index — 2026-11-30

**Status: NOT RELEASE-READY.** This index organizes existing evidence; it does not replace UAT adjudication, independent QA, regulatory assessment, or production approval.

## Candidate and environment identities

| Item | Identified value | Evidence / limitation |
|---|---|---|
| PR #15 source candidate | `review/crf30-90-followup-unified-save-20261115` @ `73a4556b24291cb36e8800c4a99b372b5c30b759` | PR #15 remains Draft, open, unmerged; its UI/common helper were not copied where they conflict with fixture auth/autosave/no-mail safeguards. |
| Final isolated integration candidate | `integration/final-uat-candidate-20261130` @ `df6d39e9c0451123d423ad3d6700442c2d1e3255` | Deployment branch `uat-fixture-isolated-20261109` points to the same commit. Python runtime unchanged; complete exact GAS Version 9 bundle imported, with isolated clasp allowlist. 60 offline endpoint groups pass. |
| UAT evidence branch | `review/pr15-authenticated-crf-integration-20261116` (latest crosswalk commit `d3721989ec5a626c57710a2df93ddd779916f687`) | Evidence branch is separate from the final integration candidate branch. |
| Isolated Streamlit fixture | `https://juog-utuc01-fixture-uat-20261109.streamlit.app/` | Distinct from `juog-utuc01-uat.streamlit.app`; fixture is labelled TEST01 / fictional data / notifications disabled. |
| PR TEST GAS project | Script `1lRscAYrtK-9rPXJKnAMnmRTcdlYEqN9FCxFxGn5G9NAWQL900HGtnG1R`; deployment `AKfycbwjtXwGtJ3OaWTi7G4tU0J3SWqnD6iYzko35NEJLfBCUMIEpetZokN8pAJI7fOTxgfd`; Version 12, v2.2.10 | Read-only management-page evidence dated 2026-11-15. Its source is not the PR #15 latest HEAD; it is not verified as the fixture's current backend. |
| Fixture workbook configured in `uat-fixture-isolated-20261109/isolated_crf_profile.json` | `1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs` | Configured fixture binding; backend Script Properties `SPREADSHEET_ID` has not been independently read back. The historical PR TEST workbook `1XEKihUvJBHP4BZNf8WMf14__zsiiZgY8ozFnhw_NZNE` is a different workbook and must not be substituted. |
| Active fixture GAS deployment (read back in Apps Script Manage deployments, 2026-11-30 JST) | Script `1_oVuL1i6Kmyu5egp-iDHIku-nN5JxoQ1ySPSluAsNc2gCFXGvBSJGDAR`; deployment `AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z`; Version 9 (2026-11-28 00:32 JST); URL `https://script.google.com/macros/s/AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z/exec` | Deployment executes as the owner and is configured for all users. UI source header is v2.2.9 / `BACKEND_VERSION` v2.2.10; deployment description pins `e8655e7` locked-recovery snapshot. All Version 9 source hashes now read back and matched; direct Script Properties readback remains outstanding. |
| Fixture ACL | TEST01 / facility TEST01; existing principal expiry extended only through 2026-12-06 23:59 JST | See `access_renewal_20261129.md` and PR comment 7252403766. No second approved test principal is identified here. |

**Final integration candidate alignment (2026-11-30):** 2026-11-30 JST: final candidate and Streamlit deployment branch both pinned to df6d39e9c0451123d423ad3d6700442c2d1e3255. Python runtime is unchanged from c13bc and measured fixture; c13bc auto-update was observed and authenticated TEST01/30d CRF rendered. Imported all nine actual GAS Version 9 source files plus manifest, each matched by Git blob SHA1 from Apps Script version-history readback. No GAS deployment or ACL changes. Replaced raw PR GAS main (35c88d...) with live hardened main (4cb319...) to retain signed entry, single-lock wrappers, privacy and workbook guards. Exact hashes: integration_evidence/isolated_source_alignment_20261130.json. Historical live_6m_v2_20261129/evidence.json receipt reports the pinned Sheet ID and audit_verified; direct Script Properties readback remains outstanding. 60 offline endpoint regression groups pass; not formal live UAT. Existing live evidence is reusable within unchanged code/environment scope; retain per-row criteria and prior QA scope. Latest df6d39 source-only rollout log not separately observed; runtime files unchanged.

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

1. Source alignment is complete: candidate and deployment branch share df6d39e9, exact GAS Version 9 source hashes match. Confirm direct Script Properties Sheet binding if required beyond the existing measured receipt. No raw PR GAS overwrite is needed. Final packaging-only rollout log has not separately been captured.
2. Run wrong-actor and wrong-facility denial with a second, real authorized test principal and inspect the independently read Sheet/audit state. Do not impersonate a person or fabricate an account.
3. Inject a genuine browser/network transport interruption during a save, recover with the same operation/UUID, and independently compare Sheet rows and append-only audit. Existing dropped-response exercises are useful evidence but are not TCP disconnection.
4. Run the same-Version concurrent correction with two independent sessions, prove one accepted successor and one conflict, then compare body/audit/operation rows. Do not mark from offline/concurrency simulation.
5. Resolve the future-date visit fixture condition without weakening clinical date validation; the existing JUOG-901 baseline makes later planned visits future-dated.
6. MAIL-02/03 require an explicitly scoped restricted test mailbox and actual success/failure measurement; outbound mail remains disabled.
7. BACKUP-01 needs a restore rehearsal on a protected isolated copy, including audit/version integrity and old-session invalidation. An existing backup alone is not restore evidence.
8. Preserve Nakamoto-sensei’s signed pre-UAT QA/photos and completed external/independent checks as completed evidence (PR comments 7134924631, 7135183051, 7135220940 and PI record). Link to their reviewed scope; do not request a repeat. If the reviewer’s existing outcome record covers this exact final candidate and new evidence, attach it. If not, only the candidate-specific delta/evidence disposition needs external QA review.
9. Complete operational owner/contact, retention, incident, change-control, training and supplier responsibility records; assess applicable GCP and regulatory controls without calling the result a certification unless supported by the competent quality/regulatory authority.

## Production boundary

No production cutover is authorized by this package. Keep production, main, and real-case data unchanged. UAT completion and production approval are separate decisions.
