# 2026-11-29 TEST01 access renewal

PI explicitly approved extending access to completion after the concrete proposal of 2026-12-06 23:59 JST. Executed a bounded renewal to that proposed date, not permanent access.

Only V3_Users!G2 in the known independently isolated workbook changed. Exact-match replacement of 2026-11-28T23:59:00+09:00 with 2026-12-06T23:59:00+09:00; response valuesChanged/rowsChanged/sheetsChanged/occurrencesChanged all 1. Fresh row read before write matched the previous snapshot. Readback confirms expiry and every other principal/role/facility/enabled field plus header and row count unchanged. No subject identifier or secret is published in this record.

Approval/execution reference: PR15 comment 7252403766. Previous value preserved there for review; rollback requires restoring only that expiry (which would deny access again). No historical CRF/audit/version rollback.

After logout and the authorized Google account chooser, the real app passed signed ui_context/ACL and displayed TEST01, notifications disabled, recovery and owned-case selection controls. The former ACL_DENIED gate is resolved. This is a live access check, not whole UAT completion. No production/main/other TEST/Stage1/S2-01 changes, new app/service, external mail or credential updates.
