# Live changed-section timing, 2026-11-29

Fixture adapter-only deployment dbd2f600a55524064238570708b0941aa39ea9a9 mirrors reviewed code 4734a7814e07e26f3c970198480b0fc09949979f after CI 46256920295 succeeded. Streamlit management log showed code update at 11:24:28 UTC and the new allowlisted timing output. Existing GAS Version 9 and configuration were unchanged.

A fictional JUOG-901 6m correction draft (baseline Version 4) changed only its reason. Browser displayed section-save completion; independent Sheets read found exactly one new SECTION_SAVE event, section 1 revision 3 at 2026-11-29T11:27:14.441Z. Other six sections remained revision 1. CRF_Followup / CRFSubmissionAudit / R1_Operations row counts remained 9 / 16 / 31 including headers; no formal submission was made.

The two ui_context samples took 8439 and 5926 ms in transport; save_section took 9501 ms. All three actor-lock waits were 0 ms. This rules out Python lock contention for these samples only. Transport includes network, GAS execution and response; it does not establish which of those dominates. No auth/session/ownership/expiry check was removed to improve speed.

Evidence: evidence.json. New formal UAT PASS: 0. PR15 register remains PASS 1 / BLOCKED 73. Offline tests and these engineering observations do not replace independent outcome QA. This evidence does not certify GCP compliance or completion.
