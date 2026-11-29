# 2026-11-29: live 6-month correction and recovered saved-screen fix

## Live execution (existing fixture code, before this fix)
- Review baseline: 82cad25f10e60bc270bfddde521695c340005f9c; deployed fixture: 14b30ce119c166c8e5605c1d9ac516c6e2e86a8d; existing GAS Version 9.
- Only fictional JUOG-901 / TEST01; notification delivery remained disabled. No production, main, protected environment, ACL, deployment or configuration changes in this execution.
- Authenticated recovery showed 6m Version 1 and its original UUID/audit. Selecting unsaved 12m did not reuse that result: the completed response was unconfirmed and blocked new submissions/autosave.
- Returned to 6m, reconciled its saved record, and entered a correction in the existing UI. All seven sections displayed saved; independent R1_DraftEvents reads confirmed the final fictional values.
- One formal-submit click created UUID 47227383-d221-413e-8a46-ead8da8bb039, expected Version 1.
- The initial UI response was SAVE_PENDING (observed at 102.06 seconds after click, not an exact service-duration measurement). This remains a failed/unfinished normal-save acknowledgement, NOT a successful normal-path result.
- Recovery UI then showed both Version 1 and Version 2 with their distinct UUIDs and audit agreement. No manual recovery-retry click or new UUID was used.
- Independent reads: CRF_Followup 6→7 rows; CRFSubmissionAudit 13→14; R1_Operations 25→27 (all counts include header). Old rows unchanged. All 14 comparison checks in evidence.json were true.
- INTENT 08:16:05.591Z → COMMIT 08:16:50.013Z. Canonical receipt existing:true, record_version:2, audit_verified:true. Four assessment dates are 2026-07-10. Source30d is Version5 / UUID63c8f016-ff9a-4c53-a335-9705a30aefb5.
- No draft deletion was observed (R1_DraftEvents remained 228 rows at final read). Do not claim cleanup completed.

## Defect reproduced and correction
After successful recovery, returning to the editor still showed the editable submission form, without the saved screen or correction-start button. The recovery code set only attempt.status=complete and omitted record_version and page sent-state flags.

isolated_recovery_ui.py now restores the saved-screen flags and the verified version only for the matching UUID, case, CRF, visit and currently authenticated actor. Identity expiry cannot update the screen. The existing correction action still independently rechecks authentication, ownership, latest version, audit and 30-day linkage before editing. No new UUID, network write, email, draft deletion or authorization bypass is introduced by this fix. Because recovery does not delete drafts, the UI explicitly retains the unconfirmed-cleanup warning. Previously confirmed cleanup is not overwritten on repeat reconciliation.

The fix is committed to the review branch only. It has NOT been deployed or live-validated. Initial SAVE_PENDING/latency and draft-cleanup completion remain unresolved.

## Regression
- Targeted recovery suite: 14 tests PASS (four new tests; nine visits covered as subcases).
- Full network-disabled run_offline.py: Python 249 PASS = fixture76 + bridge20 + PR43 + integration110.
- GAS 60 groups PASS; legacy audit-repair and 14 identity cases PASS.
- Initial targeted run exposed a test-double __getattr__ issue in the newly parameterized fake selectbox. Fixed using explicit instance dictionary; no authorization assertion was weakened.
- Existing GitHub Actions workflow invokes the same offline runner. Hosted result must be checked separately after push.

## Formal UAT
Formal PASS remains 1 / BLOCKED 73; new formal PASS 0. These are real isolated observations plus offline regression, not execution-specific independent QA approval. 6m-V2, 6m-L and NET-04 observations are linked in UAT_MAPPING.csv without changing their statuses.

