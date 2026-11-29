# Evidence reconciliation and release blockers — 2026-11-29

Source review HEAD: db7effa88cf327ba4687568f7fca5a54abdc10bc. This is an engineering crosswalk, not approved GCP conformity or a scope waiver. Old source: review/acl-connection-20261112/uat_evidence/uat67_execution_20261113/UAT67_formal_reconciliation.json. New source: integration_evidence/UAT_MAPPING.csv. Original acceptance criteria and counts remain unchanged.

## Two registers, not one counter
Old67: PASS32/FAIL1/BLOCKED29/NOT RUN5. New74: PASS1/BLOCKED73. Do not add these into a completion percentage or replace old32 with new1. CSV covers every old ID once: 42 old-domain requirements not replaced by CRF74; 25 partial requirement overlaps. This is not 42 waived requirements. Links are many-to-many and do not transfer approval or validate original attachments. Identical IDs have different meanings: old AUTH-04 privacy -> new PRIV-01; new AUTH-04 is jti replay. Old ENV-01 isolation is only partial overlap with new ENV-01 mismatch rejection.

Historical PASS32 consists of ENV2/SCR8/REG5/MDT7/CAP2/POST1/AUD3/AUTH3/DATA1. All32 retained. None newly asserted applicable to the candidate without version/environment/evidence checks.

## Current resolved technical defects
Recovery screen saved-state/correction navigation: live evidence live_recovery_display_20261129. Correction autosave block: deployed fixture184acc44c238981a64df20d8b2ee71479d42bc93, live evidence live_correction_unblock_20261129. Seven sections persisted, only changed section revision advanced, reload restored input; Version4/audit/UUID consistent. Do not rerun these exact scenarios merely because a report was refreshed. Full bundled D/V2/R cases still require remaining subcriteria and QA.

## Execution gates and concrete remaining work
1. Reliability: intermittent LOCK_TIMEOUT and long roundtrips. Instrument sanitized action timing and lock wait to distinguish Python lock vs GAS execution before changing authentication or write serialization. Do not increase assertion/session lifetimes to hide delay.
2. Live negative coverage: wrong actor/facility, invalid/expired/duplicate ACL, replay, altered payload, concurrent correction. Requires controlled existing test principals and fixture scope; never impersonate a principal or edit signed payload to claim real OIDC identity.
3. Visit coverage: current JUOG901 surgery2026-01-10 makes 12–24m future on2026-11-29. Do not weaken future-date rules or rewrite its historical baseline. Need an approved existing wholly fictional case with suitable dates, or a separately approved test-clock mechanism whose scope is explicitly recorded.
4. Notification: external email remains disabled. MAIL02 actual delivery and MAIL03 failure/unknown outcomes lack a scoped test mailbox and measurement. Broad development authorization does not fabricate recipient/receipt evidence.
5. Backup: existing backup and writer-stop evidence is reused. A backup file alone is not restored-data/audit/attachment completeness or old-session invalidation evidence. Complete an authorized restore rehearsal without overwriting protected systems.
6. Protocol/clinical: retain PI decisions and signed starting QA; verify exact implementation/requirements/evidence references. Do not convert starting QA into unseen result approval.
7. Operational release: finalize actual owner/contact, backup/retention/incident/change SOPs, training and supplier responsibilities with accountable humans. Existing source flags credential exposure/rotation and privacy residue; these are historical unresolved references requiring current verification, not a new assertion of an active leak.
8. Independent QA: present outcome-specific evidence and remaining defects to Nakamoto; do not self-sign or report completed whole-suite approval. Production approval remains separate.

## Next executable technical item
Add bounded non-sensitive per-action timing diagnostics and regression checks; then measure the same existing fixture route before further performance changes. Keep canonical UUID, actor/ACL checks, new signatures and append-only audit intact. This avoids repeatedly producing more CRF versions to investigate the same unmeasured delay.

No live writes, deployments, notifications, ACL changes or new formal PASS were performed by this reconciliation. No GCP compliance certification is claimed. Engineering receipt by a company is distinct from acceptance as a validated finished system.
